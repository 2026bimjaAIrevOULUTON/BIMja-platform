// Draws the 3D view only when something changed. A view nobody touches costs nothing: no drawing, no frame callbacks,
// only a look every quarter of a second at whether the camera or the scene is still what was drawn last.
const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
let h = 0;
const mix = (x) => { f64[0] = typeof x === "number" ? x : x ? 1 : 0; h = Math.imul(h ^ u32[0], 0x9e3779b1); h = Math.imul((h >>> 15) ^ h ^ u32[1], 0x85ebca6b); };
const MAPS = ["map", "normalMap", "bumpMap", "roughnessMap", "metalnessMap", "aoMap", "alphaMap", "emissiveMap"];
function mixMaterial(m) {
  mix(m.id); mix(m.version); mix(m.visible); mix(m.opacity); mix(m.transparent); mix(m.wireframe);
  if (m.color) { mix(m.color.r); mix(m.color.g); mix(m.color.b); } if (m.emissive) mix(m.emissive.getHex());
  for (const k of MAPS) if (m[k]) { mix(m[k].id); mix(m[k].version); }
}
function mixObject(o) {
  mix(o.id); mix(o.visible); if (!o.visible) return;
  const p = o.position, q = o.quaternion, s = o.scale; mix(p.x); mix(p.y); mix(p.z); mix(q.x); mix(q.y); mix(q.z); mix(q.w); mix(s.x); mix(s.y); mix(s.z);
  if (o.isLight) { mix(o.intensity); mix(o.castShadow); mix(o.color.getHex()); if (o.target) { mix(o.target.position.x); mix(o.target.position.y); mix(o.target.position.z); } }
  const g = o.geometry; if (g) { mix(g.id); mix(g.drawRange.start); mix(g.drawRange.count); mix(g.index?.version); for (const k in g.attributes) { const a = g.attributes[k]; mix(a.version ?? a.data?.version); } }
  if (Array.isArray(o.material)) o.material.forEach(mixMaterial); else if (o.material) mixMaterial(o.material);
  for (const c of o.children) mixObject(c);
}
/** One number for everything that decides how a scene looks. It changes when the picture would. */
export function sceneState(scene, renderer, plane) {
  h = 17; mixObject(scene); const b = scene.background, e = scene.environment;
  if (b?.isColor) mix(b.getHex()); else if (b) { mix(b.id); mix(b.version); } if (e) { mix(e.id); mix(e.version); }
  mix(scene.backgroundIntensity); mix(scene.environmentIntensity); mix(scene.environmentRotation?.y); if (plane) { mix(plane.constant); mix(plane.normal.y); }
  if (renderer) { mix(renderer.toneMapping); mix(renderer.toneMappingExposure); mix(renderer.shadowMap?.enabled); }
  return h;
}

const LOOK = 250, SCENE = 500, WARM = 300, SLOW = 0.036, COARSEST = 0.5, SEEN = 1e-4;
/**
 * step(dt, now) moves the camera and returns true while it is still under way (walking, flying); draw() draws one frame;
 * state() is the sceneState; pose() the numbers that place the camera, scaled so that a change below SEEN is less than a tenth of a pixel; locked() is true while something else draws.
 * resize(k) sets the sharpness: a graphics chip that cannot keep up gets a coarser picture while the view moves, and the full one as it stops.
 */
export function drawLoop({ step, draw, state, pose, locked = () => false, resize = null, clock = () => performance.now(),
  frame = (fn) => requestAnimationFrame(fn), later = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), hidden = () => typeof document !== "undefined" && document.hidden }) {
  let onFrame = false, timer = null, dirty = true, warm = 0, last = clock(), looked = 0, lookCost = 0, seen = null, was = null, sharp = 1, slow = 0, pace = 0, cost = 0;
  const wake = () => { if (onFrame) return; if (timer != null) { cancel(timer); timer = null; } onFrame = true; frame(tick); };
  const rest = (ms) => { if (onFrame || timer != null) return; timer = later(() => { timer = null; tick(); }, ms); };
  const touch = () => { dirty = true; warm = clock() + WARM; wake(); };
  const moved = (now, by = SEEN) => !was || now.length !== was.length || now.some((v, i) => Math.abs(v - was[i]) > by);
  function tick() {
    onFrame = false; const now = clock(), dt = Math.min(0.1, (now - last) / 1000), gap = (now - last) / 1000; last = now;
    if (hidden()) { dirty = true; return rest(1000); }
    if (locked()) { dirty = true; return rest(LOOK); }
    const busy = step(dt, now), p = pose(), move = moved(p);
    if (!move && now >= warm && moved(p, SEEN / 100)) dirty = true; // at rest: the last hair's breadth of a glide, so that the picture is exact
    if (!dirty && !move && now - looked >= Math.max(SCENE, lookCost * 50)) { const s = state(); looked = clock(); lookCost = looked - now; if (s !== seen) dirty = true; }
    if (resize) {
      if (busy || move) { if (++slow > 1) pace = slow > 2 ? pace * 0.8 + Math.min(gap, 0.5) * 0.2 : gap; /* the first gap is the wait before the movement */ if (slow > 7 && pace > SLOW && cost < pace * 500 && sharp > COARSEST) { sharp = Math.max(COARSEST, sharp * 0.75); slow = 0; resize(sharp); dirty = true; } } // drawing calls that take most of the frame are the processor's work: fewer pixels would not help
      else { slow = 0; if (sharp < 1 && now > warm) { sharp = 1; resize(1); dirty = true; } }
    }
    const drawn = dirty || move || busy;
    if (move || busy) warm = now + WARM;
    if (drawn) { was = p; const t = clock(); draw(); cost = clock() - t; if (dirty) { dirty = false; looked = 0; seen = null; } }
    if (seen === null && !move && !busy) { const t = clock(); seen = state(); looked = clock(); lookCost = looked - t; }
    if (move || busy || now < warm) wake(); else rest(LOOK);
  }
  wake();
  return { touch, wake, sharpen() { if (sharp < 1) { sharp = 1; resize(1); } } };
}

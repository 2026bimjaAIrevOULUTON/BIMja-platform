// Presentation scenery: physical sky and sky reflections, ground and paving, trees, people and illustrative
// context massing, plus procedural surface textures (brick, paving, grass, concrete, stone, timber, cladding).
// Everything here is presentation only: it never enters the model, IFC, quantities or clash checks.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Seeded random numbers, so the same settings always place the same trees and people. */
export function rng(seed = 1) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Points in an annulus around a rectangle, keeping clear of keep-out rectangles. Pure and testable. */
export function scatter({ count, seed = 1, inner, outer, avoid = [], minGap = 2 }) {
  const r = rng(seed), out = [], cx = (inner[0] + inner[2]) / 2, cz = (inner[1] + inner[3]) / 2;
  const inRect = (x, z, b, m = 0) => x > b[0] - m && x < b[2] + m && z > b[1] - m && z < b[3] + m;
  for (let tries = 0; out.length < count && tries < count * 200; tries++) {
    const a = r() * Math.PI * 2, d = outer * Math.sqrt(0.08 + 0.92 * r());
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (inRect(x, z, inner, 1.5) || avoid.some((b) => inRect(x, z, b, 1)) || out.some((p) => Math.hypot(p[0] - x, p[1] - z) < minGap)) continue;
    out.push([x, z, r()]);
  }
  return out;
}

// ---------- procedural textures (greyscale detail; the material colour tints them) ----------
const textureCache = new Map();
export const PATTERNS = ["brick", "paving", "grass", "concrete", "stone", "timber", "cladding", "plaster"];
/** Default size of one texture tile in metres [u, v] for each pattern. */
export const PATTERN_TILE = { brick: [0.9, 0.3], paving: [1.2, 1.2], grass: [4, 4], concrete: [3, 3], stone: [1.2, 0.6], timber: [1.2, 1.2], cladding: [1.2, 3], plaster: [3, 3] };
export function patternTexture(kind) {
  if (textureCache.has(kind)) return textureCache.get(kind);
  if (!PATTERNS.includes(kind)) throw Error("unknown pattern " + kind);
  const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), r = rng(kind.length * 977 + 13);
  const noise = (amp, step = 2) => { for (let y = 0; y < S; y += step) for (let x = 0; x < S; x += step) { const v = (r() - 0.5) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(x, y, step, step); } };
  g.fillStyle = "#e8e8e8"; g.fillRect(0, 0, S, S);
  if (kind === "brick") { // running bond, 4 bricks x 4 courses per tile (225 x 75 mm modules), 10 mm joints
    const bw = S / 4, bh = S / 4, j = 10;
    g.fillStyle = "#b9b5ad"; g.fillRect(0, 0, S, S);
    for (let row = 0; row < 4; row++) for (let k = -1; k < 5; k++) {
      const x = k * bw + (row % 2 ? bw / 2 : 0), shade = 205 + Math.floor(r() * 50);
      g.fillStyle = `rgb(${shade},${shade - 4},${shade - 8})`; g.fillRect(x + j / 2, row * bh + j / 2, bw - j, bh - j);
    }
    noise(0.08);
  } else if (kind === "paving") { // 200 x 100 pavers in stretcher bond with a slight tone variation
    const pw = S / 6, ph = S / 12;
    g.fillStyle = "#8c8a86"; g.fillRect(0, 0, S, S);
    for (let row = 0; row < 12; row++) for (let k = -1; k < 7; k++) { const s = 175 + Math.floor(r() * 60); g.fillStyle = `rgb(${s},${s},${s - 3})`; g.fillRect(k * pw + (row % 2 ? pw / 2 : 0) + 3, row * ph + 3, pw - 6, ph - 6); }
    noise(0.1);
  } else if (kind === "grass") { for (let i = 0; i < 9000; i++) { const s = 150 + Math.floor(r() * 100); g.fillStyle = `rgb(${s},${s},${s})`; g.fillRect(r() * S, r() * S, 2, 5); } }
  else if (kind === "concrete" || kind === "plaster") { noise(kind === "plaster" ? 0.05 : 0.1, 2); noise(0.06, 8); if (kind === "concrete") { g.strokeStyle = "rgba(0,0,0,0.25)"; g.strokeRect(1, 1, S - 2, S - 2); } }
  else if (kind === "stone") { for (let row = 0; row < 2; row++) for (let k = -1; k < 3; k++) { const s = 190 + Math.floor(r() * 50); g.fillStyle = `rgb(${s},${s - 2},${s - 6})`; g.fillRect(k * S / 2 + (row ? S / 4 : 0) + 3, row * S / 2 + 3, S / 2 - 6, S / 2 - 6); } noise(0.12); }
  else if (kind === "timber") { for (let x = 0; x < S; x += 64) { const s = 170 + Math.floor(r() * 60); g.fillStyle = `rgb(${s},${s},${s})`; g.fillRect(x + 1, 0, 62, S); for (let k = 0; k < 40; k++) { g.fillStyle = "rgba(0,0,0,0.08)"; g.fillRect(x + r() * 60, 0, 1, S); } } }
  else if (kind === "cladding") { for (let x = 0; x < S; x += 128) { g.fillStyle = "#f0f0f0"; g.fillRect(x + 2, 0, 124, S); g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(x, 0, 3, S); } noise(0.04); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  textureCache.set(kind, t); return t;
}

// ---------- entourage geometry (merged, vertex-coloured, low poly) ----------
const coloured = (geo, hex) => { const col = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.toArray(a, i * 3); geo.setAttribute("color", new THREE.BufferAttribute(a, 3)); return geo.index ? geo.toNonIndexed() : geo; };
function tree(x, y, z, k, kind) {
  const h = 4.5 + k * 4, parts = [];
  const trunk = new THREE.CylinderGeometry(0.12 + k * 0.06, 0.18 + k * 0.08, h * 0.45, 7); trunk.translate(x, y + h * 0.225, z); parts.push(coloured(trunk, "#5a4632"));
  const greens = ["#3f6b2f", "#4c7a35", "#56813a", "#38612b", "#62893f"];
  if (kind === "palm") {
    for (let i = 0; i < 7; i++) { const f = new THREE.ConeGeometry(0.35, 2.4, 4); f.rotateZ(Math.PI / 2.3); f.rotateY((i / 7) * Math.PI * 2); f.translate(x, y + h * 0.9, z); parts.push(coloured(f, greens[i % 5])); }
  } else {
    const n = 3 + Math.floor(k * 3);
    for (let i = 0; i < n; i++) {
      const s = h * (0.24 + 0.08 * Math.sin(i * 2.1 + k * 7)), ball = new THREE.IcosahedronGeometry(s, 2);
      ball.translate(x + Math.cos(i * 2.4) * s * 0.55, y + h * 0.62 + (i % 2) * s * 0.45, z + Math.sin(i * 2.4) * s * 0.55); parts.push(coloured(ball, greens[(i + Math.floor(k * 5)) % 5]));
    }
  }
  return parts;
}
function person(x, y, z, k, seed) {
  const r = rng(seed), h = 1.58 + k * 0.28, parts = [];
  const cloth = ["#2f3e56", "#7a2f2f", "#e0d6c2", "#3d5a40", "#454545", "#b8863b", "#6b5c8a", "#c95f3c"], skin = ["#8d5a3b", "#c08a62", "#e0b08c", "#6b4430"];
  const legs = new THREE.CylinderGeometry(0.09, 0.07, h * 0.47, 6); legs.translate(-0.07, y + h * 0.235, 0); const legs2 = legs.clone(); legs2.translate(0.14, 0, 0);
  const body = new THREE.CapsuleGeometry(0.17, h * 0.26, 3, 8); body.translate(0, y + h * 0.66, 0);
  const head = new THREE.SphereGeometry(0.105, 10, 8); head.translate(0, y + h * 0.92, 0);
  const trousers = cloth[Math.floor(r() * cloth.length)], top = cloth[Math.floor(r() * cloth.length)];
  for (const [geo, col] of [[legs, trousers], [legs2, trousers], [body, top], [head, skin[Math.floor(r() * skin.length)]]]) { geo.rotateY(r() * Math.PI * 2 * 0 + k * 6.28); geo.translate(x, 0, z); parts.push(coloured(geo, col)); }
  return parts;
}
function contextBlock(x0, z0, w, d, h, y, r) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x0 + w / 2, y + h / 2, z0 + d / 2);
  const tone = ["#d8d2c6", "#cfc6b8", "#e2ddd3", "#c9c2b5", "#d6cfc1", "#bdb6aa"][Math.floor(r() * 6)];
  return coloured(g, tone);
}

export class Scenery {
  constructor(viewer) { this.gen = 0; this.viewer = viewer; this.group = new THREE.Group(); this.group.name = "bimja-scenery"; viewer.scene.add(this.group); this.sky = null; this.envTarget = null; this.key = ""; }
  dispose() { this.clear(); this.envTarget?.dispose(); this.envTarget = null; }
  clear() { for (const c of this.group.children.slice()) { c.geometry?.dispose(); [].concat(c.material).forEach((m) => m?.dispose?.()); this.group.remove(c); } this.sky = null; }
  /** Build or rebuild the scenery for environment settings `env` around the model box `box` (viewer units, metres, y up). */
  async apply(env, profile, box, sunDir) {
    const viewer = this.viewer, scene = viewer.scene;
    const wanted = env.sky === "physical" || env.ground || env.entourage || env.context;
    const key = JSON.stringify([env.sky, env.sky_turbidity, env.ground, env.entourage, env.context, sunDir, box.isEmpty() ? null : [box.min.toArray(), box.max.toArray()], profile.shadows]);
    if (key === this.key) return { environment: this.envTarget?.texture ?? null, background: this.background ?? null };
    // Builds can overlap while the sky module loads: each call takes a generation number, does its async work first,
    // and only the newest call touches the group or the cache; an older call that resumes late returns without effect.
    const gen = ++this.gen;
    const SkyMod = env.sky === "physical" && wanted && !box.isEmpty() ? await import("three/examples/jsm/objects/Sky.js") : null;
    if (gen !== this.gen) return { stale: true };
    this.key = ""; this.clear();
    if (!wanted || box.isEmpty()) { this.envTarget?.dispose(); this.envTarget = null; this.background = null; this.key = key; return { environment: null }; }
    const b = box, gy = env.ground?.y ?? b.min.y, size = b.getSize(new THREE.Vector3()), span = Math.max(size.x, size.z, 10);
    const foot = [b.min.x, b.min.z, b.max.x, b.max.z];
    let environment = null;
    if (env.sky === "physical") {
      const { Sky } = SkyMod;
      const sky = new Sky(); sky.scale.setScalar(4000); sky.name = "sky"; sky.userData.scenery = true;
      const u = sky.material.uniforms, d = sunDir || [0.4, 0.7, 0.3];
      const elev = Math.asin(Math.max(-1, Math.min(1, d[2])));
      u.turbidity.value = env.sky_turbidity ?? (elev < 0.2 ? 6 : 3.5); u.rayleigh.value = elev < 0.2 ? 2.6 : 1.6; u.mieCoefficient.value = 0.006; u.mieDirectionalG.value = 0.86;
      u.sunPosition.value.set(d[0], d[2], -d[1]).normalize();
      // Sky reflections: render the sky alone into a prefiltered environment map.
      const envScene = new THREE.Scene(), skyCopy = new Sky(); skyCopy.scale.setScalar(4000); skyCopy.material.uniforms = THREE.UniformsUtils.clone(u); envScene.add(skyCopy);
      const pm = new THREE.PMREMGenerator(viewer.renderer); this.envTarget?.dispose(); this.envTarget = pm.fromScene(envScene, 0, 0.1, 5000); pm.dispose(); skyCopy.geometry.dispose(); skyCopy.material.dispose();
      environment = this.envTarget.texture; sky.geometry.dispose(); sky.material.dispose(); this.sky = null;
      this.background = environment; // the prefiltered sky doubles as the visible background (no far-plane limit)
    } else { this.envTarget?.dispose(); this.envTarget = null; this.background = null; }
    const shadows = !!profile.shadows;
    const add = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.userData.scenery = true; m.receiveShadow = shadows; m.castShadow = shadows && name !== "ground"; this.group.add(m); return m; };
    if (env.ground) {
      const R = env.ground.radius ?? Math.max(1500, span * 40), margin = env.ground.apron ?? 4;
      const grass = patternTexture("grass").clone(); grass.needsUpdate = true; grass.repeat.set(R / 2, R / 2);
      const gGeo = new THREE.CircleGeometry(R, 64); gGeo.rotateX(-Math.PI / 2); gGeo.translate(0, gy - 0.02, 0); gGeo.translate((foot[0] + foot[2]) / 2, 0, (foot[1] + foot[3]) / 2);
      // UVs in metres for repeat
      const uv = gGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, gGeo.attributes.position.getX(i) / 4, gGeo.attributes.position.getZ(i) / 4); grass.repeat.set(1, 1);
      add(gGeo, new THREE.MeshStandardMaterial({ color: env.ground.color || "#7d9a5a", map: grass, roughness: 0.95 }), "ground");
      if (margin > 0) {
        const pav = patternTexture("paving").clone(); pav.needsUpdate = true;
        const w = foot[2] - foot[0] + margin * 2, d = foot[3] - foot[1] + margin * 2, p = new THREE.PlaneGeometry(w, d); p.rotateX(-Math.PI / 2);
        p.translate((foot[0] + foot[2]) / 2, gy - 0.005, (foot[1] + foot[3]) / 2);
        const puv = p.attributes.uv; for (let i = 0; i < puv.count; i++) puv.setXY(i, p.attributes.position.getX(i) / 1.2, p.attributes.position.getZ(i) / 1.2);
        add(p, new THREE.MeshStandardMaterial({ color: env.ground.apron_color || "#b9b3a8", map: pav, roughness: 0.85 }), "apron");
      }
    }
    const avoid = [];
    if (env.context?.buildings) {
      const c = env.context, r = rng(c.seed ?? 7), parts = [], ring0 = c.ring ?? Math.max(span * 2.2, 40), cx = (foot[0] + foot[2]) / 2, cz = (foot[1] + foot[3]) / 2;
      for (let i = 0; i < c.buildings; i++) {
        const a = (i / c.buildings) * Math.PI * 2 + r() * 0.3, d = ring0 + r() * ring0 * 0.9, w = 10 + r() * 16, dd = 10 + r() * 18;
        const h = (c.min_height ?? 6) + r() * ((c.max_height ?? 24) - (c.min_height ?? 6));
        const x0 = cx + Math.cos(a) * d - w / 2, z0 = cz + Math.sin(a) * d - dd / 2; avoid.push([x0, z0, x0 + w, z0 + dd]);
        parts.push(contextBlock(x0, z0, w, dd, h, gy, r));
      }
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: patternTexture("plaster") });
      const m = add(mergeGeometries(parts), mat, "context"); m.userData.illustrative = "Context massing: illustrative, not surveyed";
    }
    if (env.entourage) {
      const e = env.entourage; for (const k of e.keep_clear || []) avoid.push(k); const inner = [foot[0] - (env.ground?.apron ?? 4), foot[1] - (env.ground?.apron ?? 4), foot[2] + (env.ground?.apron ?? 4), foot[3] + (env.ground?.apron ?? 4)];
      if (e.trees) {
        const pts = scatter({ count: e.trees, seed: e.seed ?? 3, inner, outer: Math.max(span * 1.6, 30), avoid, minGap: 3.5 }), parts = [];
        pts.forEach(([x, z, k], i) => parts.push(...tree(x, gy, z, k, e.palms && i % 4 === 0 ? "palm" : "broadleaf")));
        if (parts.length) add(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), "trees");
      }
      if (e.people) {
        const near = [inner[0] - 0.5, inner[1] - 0.5, inner[2] + 0.5, inner[3] + 0.5];
        const pts = scatter({ count: e.people, seed: (e.seed ?? 3) + 11, inner: near, outer: Math.max(span * 0.9, 14), avoid, minGap: 0.9 }), parts = [];
        pts.forEach(([x, z, k], i) => parts.push(...person(x, gy, z, k, i + 1)));
        if (parts.length) add(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), "people");
      }
    }
    this.key = key; // cache only a completed build
    return { environment, background: this.background ?? null };
  }
}

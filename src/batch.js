// Draws a large authored model fast. Thousands of separate meshes cost one draw call each; here their triangles go into
// one shared buffer and are drawn with one call per material. The meshes themselves stay in the scene for picking,
// boxes, visibility and materials, on a layer the camera does not draw. sync() runs before each frame and follows them:
// a part that is hidden, moved, highlighted or given another material changes only the index lists of the materials involved.
import * as THREE from "three";

export const PICK_LAYER = 1, BATCH_FROM = 3000;
const TEX = ["map", "normalMap", "bumpMap", "roughnessMap", "metalnessMap", "aoMap", "alphaMap", "emissiveMap"];
const plain = (mt) => mt && !Array.isArray(mt) && !TEX.some((k) => mt[k]);

export class Batcher {
  constructor() { this.group = new THREE.Group(); this.group.name = "batches"; this.group.userData.batch = true; this.items = []; this.sets = new Map(); this.stats = { draws: 0 }; }
  get on() { return this.items.length > 0; }
  clear() { for (const s of this.sets.values()) this._drop(s, true); this.sets.clear(); this.items = []; this.pos = this.nor = null; }
  _drop(s, all = false) { const g = s.mesh.geometry; this.group.remove(s.mesh); if (!all) { g.deleteAttribute("position"); g.deleteAttribute("normal"); } g.dispose(); } // the shared buffer stays on the graphics card
  /** Take over the drawing of these meshes. Fewer than BATCH_FROM are left alone. */
  set(meshes, from = BATCH_FROM) {
    this.clear(); if (meshes.length < from) return false;
    let n = 0; for (const m of meshes) n += m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count;
    const P = new Float32Array(n * 3), N = new Int16Array(n * 4), v = new THREE.Vector3(), nm = new THREE.Matrix3(); let at = 0;
    for (const m of meshes) {
      m.updateMatrix(); nm.getNormalMatrix(m.matrix); const g = m.geometry, p = g.attributes.position, q = g.attributes.normal, ix = g.index, c = ix ? ix.count : p.count, first = at;
      for (let i = 0; i < c; i++, at++) { const k = ix ? ix.getX(i) : i; v.fromBufferAttribute(p, k).applyMatrix4(m.matrix); P[at * 3] = v.x; P[at * 3 + 1] = v.y; P[at * 3 + 2] = v.z;
        if (q) { v.fromBufferAttribute(q, k).applyMatrix3(nm).normalize(); N[at * 4] = v.x * 32767; N[at * 4 + 1] = v.y * 32767; N[at * 4 + 2] = v.z * 32767; } }
      this.items.push({ m, first, count: c, mat: null, x: m.position.x, y: m.position.y, z: m.position.z, r: m.rotation.y, s: m.scale.y });
    }
    this.pos = new THREE.BufferAttribute(P, 3); this.nor = new THREE.BufferAttribute(N, 4, true); this.sync(); return true;
  }
  /** Follow the meshes; returns how many materials were rebuilt. */
  sync() {
    if (!this.on) return 0; const dirty = new Set();
    for (const it of this.items) {
      const m = it.m, own = plain(m.material) && m.position.x === it.x && m.position.y === it.y && m.position.z === it.z && m.rotation.y === it.r && m.scale.y === it.s, mat = own && m.visible ? m.material : null;
      const layer = own ? PICK_LAYER : 0; if (m.layers.mask !== 1 << layer) m.layers.set(layer); // a moved or textured part draws itself
      if (mat !== it.mat) { if (it.mat) dirty.add(it.mat); if (mat) dirty.add(mat); it.mat = mat; }
    }
    if (dirty.size) {
      const lists = new Map([...dirty].map((d) => [d, []])); for (const it of this.items) if (it.mat) lists.get(it.mat)?.push(it);
      for (const [mat, list] of lists) {
        const old = this.sets.get(mat); if (old) { this._drop(old); this.sets.delete(mat); } if (!list.length) continue;
        const ix = new Uint32Array(list.reduce((s, i) => s + i.count, 0)); let k = 0; for (const it of list) for (let i = 0; i < it.count; i++) ix[k++] = it.first + i;
        const g = new THREE.BufferGeometry(); g.setAttribute("position", this.pos); g.setAttribute("normal", this.nor); g.setIndex(new THREE.BufferAttribute(ix, 1));
        const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.userData.batch = true; this.group.add(mesh); this.sets.set(mat, { mesh, lead: list[0].m });
      }
    }
    for (const { mesh, lead } of this.sets.values()) { mesh.castShadow = lead.castShadow; mesh.receiveShadow = lead.receiveShadow; mesh.renderOrder = lead.renderOrder; }
    this.stats.draws = this.sets.size; return dirty.size;
  }
}

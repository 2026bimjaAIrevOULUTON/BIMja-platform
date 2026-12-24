// Large models: one draw per material, and the picture follows visibility, highlight and moves.
import assert from "node:assert/strict"; import * as THREE from "three"; import { Batcher } from "../src/batch.js";
const A = new THREE.MeshStandardMaterial(), B = new THREE.MeshStandardMaterial(), H = new THREE.MeshStandardMaterial(), T = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
const ms = Array.from({ length: 40 }, (_, i) => { const m = new THREE.Mesh(i % 3 ? new THREE.BoxGeometry(1, 2, 3) : new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), i % 2 ? A : B); m.position.x = i * 5; m.rotation.y = i / 7; return m; });
const b = new Batcher(); assert.equal(b.set(ms), false, "small models are drawn as before"); assert.equal(b.on, false); assert.equal(b.set(ms, 10), true); assert.equal(b.group.children.length, 2);
const tris = (mt) => b.sets.get(mt)?.mesh.geometry.index.count / 3 || 0; assert.deepEqual([tris(A), tris(B)], [240, 240]);
ms.forEach((m) => m.updateMatrixWorld()); const camera = new THREE.PerspectiveCamera(); assert.ok(ms.every((m) => !m.layers.test(camera.layers)), "single meshes are not drawn"); const ray = new THREE.Raycaster(new THREE.Vector3(5, 10, 0), new THREE.Vector3(0, -1, 0)); ray.layers.enableAll(); assert.equal(ray.intersectObjects(ms, false)[0].object, ms[1], "but are picked");
// same place in space
const box = (o) => new THREE.Box3().setFromObject(o, true), all = new THREE.Box3(); ms.forEach((m) => { m.updateMatrixWorld(); all.union(box(m)); }); const got = new THREE.Box3(); b.group.children.forEach((m) => got.union(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position))); assert.ok(all.min.distanceTo(got.min) < 1e-4 && all.max.distanceTo(got.max) < 1e-4);
assert.equal(b.sync(), 0, "nothing changed, nothing rebuilt"); ms[1].visible = false; assert.equal(b.sync(), 1); assert.equal(tris(A), 228); ms[3].material = H; b.sync(); assert.deepEqual([tris(A), tris(H)], [216, 12]);
ms[1].visible = true; ms[3].material = A; b.sync(); assert.deepEqual([tris(A), tris(H), b.sets.size], [240, 0, 2]); ms[5].position.y = 1; ms[7].material = T; b.sync(); assert.equal(tris(A), 216); assert.ok(ms[5].layers.test(camera.layers) && ms[7].layers.test(camera.layers), "a moved or textured part draws itself");
b.clear(); assert.equal(b.group.children.length, 0); console.log("batch: ok");

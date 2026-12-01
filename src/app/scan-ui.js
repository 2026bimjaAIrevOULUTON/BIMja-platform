// Scan to BIM section of the Coordinate pane: open a point cloud (E57, LAS, LAZ, PLY, PTS, PTX, XYZ…), see it in the
// 3D view, detect floors, walls, columns and pipes, model them (as a change to approve), or sample an RCP/RCS
// through Revit. Points stay in memory; the project keeps metadata and detections.
import * as THREE from "three";
import { sniff, warmLaz, NATIVE_ELSEWHERE } from "../scan/readers.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function installScanUI({ bus, run, toast, viewer }) {
  let cloudObj = null; let detObj = null;
  const info = (h) => { $("#scanInfo").innerHTML = h; };
  const show = (id) => {
    const d = bus.scanData.get(id); const c = bus.extra.scan?.clouds?.[id]; if (!d || !c || !viewer) return;
    if (cloudObj) { viewer.scene.remove(cloudObj); cloudObj.geometry.dispose(); }
    const n = d.points.length / 3; const step = Math.max(1, Math.ceil(n / 600000)); const m = Math.ceil(n / step); const pos = new Float32Array(m * 3); const col = d.colors ? new Float32Array(m * 3) : null;
    const off = c.origin.map((v, i) => v + c.shift[i]);
    for (let i = 0, j = 0; i < n && j < m; i += step, j++) { const x = d.points[i * 3] + off[0], y = d.points[i * 3 + 1] + off[1], z = d.points[i * 3 + 2] + off[2];
      pos[j * 3] = x / 1000; pos[j * 3 + 1] = z / 1000; pos[j * 3 + 2] = -y / 1000; if (col) { col[j * 3] = d.colors[i * 3] / 255; col[j * 3 + 1] = d.colors[i * 3 + 1] / 255; col[j * 3 + 2] = d.colors[i * 3 + 2] / 255; } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); if (col) g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    cloudObj = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.02, vertexColors: !!col, color: col ? 0xffffff : 0x8fd3ff, sizeAttenuation: true }));
    cloudObj.name = `scan:${id}`; viewer.scene.add(cloudObj); viewer.render?.();
  };
  $("#scanFile").onchange = async (ev) => {
    const f = ev.target.files?.[0]; ev.target.value = ""; if (!f) return;
    const ext = f.name.toLowerCase().split(".").pop(); if (NATIVE_ELSEWHERE[ext]) { info(esc(NATIVE_ELSEWHERE[ext])); return; }
    info(`Reading ${esc(f.name)} (${(f.size / 1e6).toFixed(1)} MB)…`);
    const bytes = new Uint8Array(await f.arrayBuffer()); if (sniff(f.name, bytes) === "laz") { try { await warmLaz(); } catch (e) { info(`LAZ decoder could not load: ${esc(e.message)}`); return; } }
    const key = `ui:${Date.now()}`; bus.scanStage.set(key, bytes);
    const units = /\.(xyz|txt|csv|asc|pts)$/i.test(f.name) ? (prompt("Units of the coordinates in this file (m, mm, cm, ft, in)", "m") || "m") : "m";
    const r = await run("scan_import", { stage: key, name: f.name, units }); if (!r.ok) { bus.scanStage.delete(key); info(esc(r.refusals?.[0]?.message || "could not read the file")); return; }
    const d = r.data; info(`<b>${esc(d.name)}</b> · ${d.points.toLocaleString()} points${d.note ? ` (${esc(d.note)})` : ""}${d.placed_by.some((v) => v) ? ` · moved by ${d.placed_by.map((v) => Math.round(v / 1000)).join(", ")} m to the project origin` : ""}. Next: Detect.`); show(d.id);
  };
  $("#scanDetect").onclick = async () => {
    info("Detecting floors, walls, columns and pipes…"); await new Promise((r) => setTimeout(r, 30));
    const r = await run("scan_detect", {}); if (!r.ok) return; const d = r.data; const c = d.counts || {};
    info(`Found ${c.floor || 0} floors, ${c.wall || 0} walls, ${c.column || 0} columns, ${c.pipe || 0} pipes, ${c.ceiling || 0} ceilings on ${d.levels.length} levels. Next: Model it.`);
    if (viewer) { if (detObj) viewer.scene.remove(detObj); const g = new THREE.Group(); const mat = new THREE.LineBasicMaterial({ color: 0xc8ff3d });
      const v3 = (x, y, z) => new THREE.Vector3(x / 1000, z / 1000, -y / 1000);
      for (const e of bus.extra.scan.detections[d.scan].elements) { const pts = e.kind === "wall" ? [v3(...e.start, e.base_z), v3(...e.end, e.base_z), v3(...e.end, e.base_z + e.height), v3(...e.start, e.base_z + e.height), v3(...e.start, e.base_z)]
          : e.kind === "pipe" ? [v3(...e.start), v3(...e.end)] : e.kind === "floor" ? [...e.boundary, e.boundary[0]].map((p) => v3(p[0], p[1], e.level_z)) : e.kind === "column" ? [v3(...e.center, e.base_z), v3(...e.center, e.base_z + e.height)] : null;
        if (pts) g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat)); }
      detObj = g; viewer.scene.add(g); viewer.render?.(); }
  };
  $("#scanToBim").onclick = async () => { const r = await run("scan_to_bim", {}); if (r.ok) { info(`Modelled ${r.data.made} elements${r.data.skipped.length ? `, ${r.data.skipped.length} skipped (${esc(r.data.skipped[0].why)})` : ""}. Provenance and fit are on each element.`); if (detObj) { viewer.scene.remove(detObj); detObj = null; } } };
  $("#scanRevit").onclick = async () => {
    const p = $("#scanRcp").value.trim();
    if (p) { const r = await run("revit_pointcloud", { action: "link", path: p }); if (!r.ok) return; }
    const r = await run("revit_pointcloud", { action: "sample", name: p ? p.split(/[\\/]/).pop() : "Revit point cloud" }); if (r.ok) info(`Asked Revit to ${p ? "link and " : ""}sample the point cloud${r.data.connected ? "" : " (waits until the bridge connects)"}; the points arrive as an import to approve.`);
  };
  bus.on((ev) => { if (ev.type === "applied" && ev.entry?.name === "scan_import" && ev.result?.data?.id) show(ev.result.data.id); });
  return { show };
}

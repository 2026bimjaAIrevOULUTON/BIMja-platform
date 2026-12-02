// Sheets in 3D: place a sheet's views in the model at their cut planes (like Revizto's sheet overlay), and find
// every sheet that shows the selected element. Uses the exact sheet-to-model transforms BIMja records when it
// composes each sheet.
import * as THREE from "three";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function installSheetUI({ bus, run, viewer }) {
  let group = null;
  const v3 = (p) => new THREE.Vector3(p[0] / 1000, p[2] / 1000, -p[1] / 1000);
  const clear = () => { if (group) { viewer.scene.remove(group); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); group = null; viewer.render?.(); } };
  bus.register("sheet_overlay", (a) => {
    if (a.off) { clear(); return { shown: false }; }
    const r = bus.execute({ name: "sheet_segments", args: { sheet: a.sheet, ...(a.viewport ? { viewport: a.viewport } : {}) }, actor: "human" });
    if (!r.ok) throw Object.assign(new Error(r.refusals?.[0]?.message || "no sheet"), { code: r.refusals?.[0]?.code || "bad_arg" });
    clear(); group = new THREE.Group(); group.name = `sheet:${a.sheet}`;
    const op = Math.max(0.1, Math.min(1, +(a.opacity ?? 0.9)));
    for (const vp of r.data.viewports) {
      const pos = new Float32Array(vp.segments.length * 6); vp.segments.forEach(([p, q], i) => { const A = v3(p), B = v3(q); pos.set([A.x, A.y, A.z, B.x, B.y, B.z], i * 6); });
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const col = vp.kind === "plan" ? 0xe63346 : vp.kind === "section" ? 0x1f5f8b : 0x2e7d32;
      const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: col, transparent: op < 1, opacity: op, depthTest: false })); m.renderOrder = 10; m.name = vp.view; group.add(m);
    }
    viewer.scene.add(group); viewer.render?.();
    return { sheet: r.data.sheet, number: r.data.number, views: r.data.viewports.map((v) => ({ viewport: v.viewport, view: v.view, segments: v.segments.length })), segments: r.data.count };
  }, { kind: "view" });

  const fill = () => { const sel = $("#ovSheet"); const cur = sel.value; const list = bus.extra.docs?.sheets || [];
    sel.innerHTML = `<option value="">Pick a sheet</option>` + list.map((s) => `<option value="${esc(s.id)}">${esc(s.id)} ${esc(s.title)}</option>`).join(""); sel.value = cur; };
  bus.on((e) => { if (e?.type === "applied" || e?.cmd) fill(); }); setTimeout(fill, 0); $("#ovSheet").onfocus = fill;
  $("#ovShow").onclick = async () => { const id = $("#ovSheet").value; if (!id) { $("#ovInfo").textContent = "Pick a sheet first (create the sheet set if there is none)."; return; }
    const r = await run("sheet_overlay", { sheet: id, opacity: +$("#ovOpacity").value }, { quiet: true }); if (r.ok) $("#ovInfo").innerHTML = `${esc(r.data.number)}: ${r.data.views.map((v) => `${esc(v.view)} (${v.segments})`).join(", ")}`; };
  $("#ovHide").onclick = () => run("sheet_overlay", { off: true }, { quiet: true });
  $("#ovOpacity").oninput = () => { group?.traverse((o) => { if (o.material) { o.material.opacity = +$("#ovOpacity").value; o.material.transparent = true; } }); viewer.render?.(); };
  $("#ovLocate").onclick = async () => { const el = window.__bimjaSelectedAuthored; if (!el) { $("#ovInfo").textContent = "Select an authored element first."; return; }
    const r = await run("sheet_locate", { element: el }, { quiet: true }); if (!r.ok) return;
    $("#ovInfo").innerHTML = r.data.sheets.length ? r.data.sheets.map((h) => `<div class="note">${esc(h.number)} · ${esc(h.view)} at ${h.at_mm[0]}, ${h.at_mm[1]} mm</div>`).join("") : "No sheet shows this element yet."; };
}

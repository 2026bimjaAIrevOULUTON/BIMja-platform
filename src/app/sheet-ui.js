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

// ---------- PDFs from other tools: read with pdf.js, import, align to the model's grids, show as an image in 3D
export function installPdfUI({ bus, run, viewer }) {
  const store = (bus.pdfBytes ||= new Map()); let last = null; let tex = null;
  const fillLevels = () => { const sel = $("#pdfLevel"); sel.innerHTML = bus.model.data.levels.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join(""); };
  setTimeout(fillLevels, 0); $("#pdfLevel").onfocus = fillLevels;
  $("#pdfFile").onchange = async (e) => { const f = e.target.files?.[0]; if (!f) return; $("#pdfInfo").textContent = "Reading the PDF…";
    try { const bytes = new Uint8Array(await f.arrayBuffer()); const { readPdf } = await import("../docs/pdfsheet.js"); const pages = await readPdf(bytes.slice());
      const r = await run("sheet_import", { name: f.name, pages }); if (!r.ok) return; r.data.sheets.forEach((s) => store.set(s.sheet, { bytes, page: s.page })); last = r.data.sheets[0].sheet;
      $("#pdfInfo").innerHTML = r.data.sheets.map((s) => `${esc(s.sheet)}: ${s.sheet_size || `${s.size_mm[0]} × ${s.size_mm[1]} mm`}${s.scale ? `, 1:${s.scale}` : ", scale not stated"}`).join("<br>"); }
    catch (err) { $("#pdfInfo").textContent = `Could not read the PDF: ${err.message}`; } };
  $("#pdfAlign").onclick = async () => { if (!last) { $("#pdfInfo").textContent = "Import a PDF first."; return; }
    const r = await run("sheet_align", { sheet: last, mode: "grids", level: $("#pdfLevel").value }, { quiet: true });
    $("#pdfInfo").innerHTML = r.ok ? `Aligned at 1:${r.data.scale}, residual ${r.data.residual_mm} mm, grids ${[...r.data.matched.x, ...r.data.matched.y].join(", ")}${r.data.warnings.map((w) => `<div class="note">${esc(w)}</div>`).join("")}` : esc(r.refusals?.[0]?.message || "could not align"); };
  $("#pdfShow").onclick = async () => { if (!last) return; await showPdf(last); };
  async function showPdf(id) {
    const s = bus.extra.docs?.external?.[id]; const vp = s?.viewports?.find((v) => v.anchored); const src = store.get(id);
    if (!vp || !src) { $("#pdfInfo").textContent = vp ? "Re-open the PDF file to show it (PDFs are not stored in the project)." : "Align the drawing first."; return; }
    const { loadPdfjs } = await import("../docs/pdfsheet.js"); const lib = await loadPdfjs(); const doc = await lib.getDocument({ data: src.bytes.slice() }).promise; const page = await doc.getPage(src.page);
    const v = page.getViewport({ scale: Math.min(3, 4096 / Math.max(page.view[2], page.view[3])) }); const c = document.createElement("canvas"); c.width = v.width; c.height = v.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: v }).promise;
    if (tex) { viewer.scene.remove(tex); tex.geometry.dispose(); tex.material.map.dispose(); tex.material.dispose(); }
    const [w, h] = s.size_mm; const m = vp.sheet_to_model; const P = (x, y) => { const q = [m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13], m[2] * x + m[6] * y + m[14]]; return [q[0] / 1000, q[2] / 1000, -q[1] / 1000]; };
    const g = new THREE.BufferGeometry(); const corners = [P(0, 0), P(w, 0), P(w, h), P(0, h)];
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(corners.flat()), 3)); g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    tex = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: +($("#ovOpacity")?.value || 0.85), side: THREE.DoubleSide, depthWrite: false })); tex.renderOrder = 9; tex.name = `pdf:${id}`;
    viewer.scene.add(tex); viewer.render?.(); $("#pdfInfo").textContent = `${id} shown at ${vp.plane} mm`;
  }
  return { showPdf };
}

// Site workflows section of the Coordinate pane: raise records, draft an RFI from a clash, work the register.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
// the next steps a person can take from each status, with the data each needs (asked for in a prompt)
const NEXT = {
  rfi: { draft: [["open", "Issue"]], open: [["answered", "Answer", "response"]], answered: [["closed", "Close"], ["open", "Reopen"]] },
  submittal: { draft: [["submitted", "Submit"]], submitted: [["under_review", "Start review"]], under_review: [["returned", "Return", "code"]], returned: [["closed", "Close"], ["submitted", "Resubmit"]] },
  inspection: { draft: [["requested", "Request"]], requested: [["inspected", "Record result", "result"]], inspected: [["closed", "Close"]] },
  ncr: { draft: [["open", "Open"]], open: [["action_proposed", "Propose action", "action"]], action_proposed: [["verified", "Verify"], ["open", "Reject action"]], verified: [["closed", "Close"]] },
  permit: { draft: [["requested", "Request"]], requested: [["approved", "Approve"]], approved: [["active", "Start"]], active: [["suspended", "Suspend", "note"], ["closed", "Close"]], suspended: [["active", "Resume"], ["closed", "Close"]] },
};

// photos stay on the device: IndexedDB keyed by hash (the project keeps only metadata)
const idb = () => new Promise((res, rej) => { const r = indexedDB.open("bimja-media", 1); r.onupgradeneeded = () => r.result.createObjectStore("blobs"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbPut = async (k, v) => { try { const d = await idb(); await new Promise((res) => { const t = d.transaction("blobs", "readwrite"); t.objectStore("blobs").put(v, k); t.oncomplete = res; t.onerror = res; }); } catch { /* storage unavailable */ } };
const idbGet = async (k) => { try { const d = await idb(); return await new Promise((res) => { const q = d.transaction("blobs").objectStore("blobs").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch { return null; } };
const shrink = (file, max = 1600) => new Promise((res, rej) => { const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL("image/jpeg", 0.8).split(",")[1]); URL.revokeObjectURL(img.src); }; img.onerror = rej; img.src = URL.createObjectURL(file); });

export function installFieldUI({ bus, run, toast, downloadBlob }) {
  const info = (h) => { $("#fldInfo").innerHTML = h; };
  const by = () => $("#fldBy").value.trim() || undefined;
  $("#fldContract").value = bus.extra.field?.contract || "";
  $("#fldContract").onchange = () => run("field_setup", { contract: $("#fldContract").value });
  $("#fldNew").onclick = async () => {
    const sel = window.__bimjaSelectedAuthored; const type = $("#fldType").value; const a = { type, title: $("#fldTitle").value, description: $("#fldDesc").value, by: by(), ...(sel ? { elements: [sel] } : {}) };
    if (type === "permit") { const zone = prompt("Zone or work area for the permit", "L1"); if (!zone) return; const d = new Date(); a.zone = zone; a.permit_type = prompt("Permit type: hot_work, work_at_height, confined_space, excavation, electrical_isolation, lifting", "hot_work"); a.valid_from = d.toISOString(); a.valid_to = new Date(+d + 8 * 3600e3).toISOString(); }
    const r = await run("field_record", a); if (r.ok) { $("#fldTitle").value = ""; $("#fldDesc").value = ""; show(r.data.id); }
  };
  $("#fldDraftClash").onclick = async () => {
    const c = await run("clash_model", { a: "all", b: "all", ignore_same_discipline: false, limit: 20 }, { quiet: true }); if (!c.ok) return;
    const top = (c.data.clashes || []).sort((x, y) => (y.volume_m3 || 0) - (x.volume_m3 || 0))[0]; if (!top) { info("No clashes in the model: nothing to raise."); return; }
    const r = await run("field_draft", { from: { kind: "clash", clash: { a: top.a, b: top.b, volume_m3: top.volume_m3 } }, by: by() }); if (r.ok) show(r.data.id);
  };
  $("#fldRegister").onclick = () => list();
  $("#fldQr").onclick = async () => { const el = window.__bimjaSelectedAuthored; if (!el) { info("Select a room or element first."); return; }
    const isRoom = bus.model.elements.find((e) => e.id === el)?.kind === "room"; const r = await run("qr", { action: "generate", target: isRoom ? { room: el } : { element: el } }); if (!r.ok) return;
    info(`<div style="width:180px;background:#fff;padding:6px">${r.data.svg}</div><div class="note">${esc(r.data.code)} · print and fix on site; a phone camera opens BIMja here</div>`); };
  // opened from a QR scan: …/#qr=CODE
  const fromHash = async () => { const m = location.hash.match(/qr=([^&]+)/); if (!m) return; const r = await run("qr", { action: "resolve", code: m[1] }, { quiet: true }); if (!r.ok) { info(`QR ${esc(m[1])} is not in this project (open the project it belongs to).`); return; }
    const d = r.data; if (d.kind === "record") return show(d.id);
    if (d.kind !== "sheet") await run("isolate", { ids: [d.id] }, { quiet: true });
    info(`<b>${esc(d.name || d.id)}</b>${d.warning ? `<div class="note">⚠ ${esc(d.warning)}</div>` : ""}${(d.open_records || []).map((x) => `<div class="note"><a href="#" data-fld="${esc(x.id)}">${esc(x.id)}</a> ${esc(x.title)} · ${esc(x.status)}</div>`).join("")}${(d.sheets || []).map((h) => `<div class="note">On ${esc(h.number)} (${esc(h.view)})</div>`).join("")}`);
    $("#fldInfo").querySelectorAll("[data-fld]").forEach((a) => { a.onclick = (e) => { e.preventDefault(); show(a.dataset.fld); }; }); };
  window.addEventListener("hashchange", fromHash); setTimeout(fromHash, 1500);
  $("#fldXlsx").onclick = async () => { const r = await run("field_register", { format: "xlsx" }, { quiet: true }); if (r.ok) downloadBlob(r.data.file, new Blob([b64(r.data.base64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); };

  async function list() {
    const r = await run("field_register", {}, { quiet: true }); if (!r.ok) return; const d = r.data;
    if (!d.records.length) { info("No site records yet. Raise one above, or draft an RFI from a clash."); return; }
    const k = Object.entries(d.kpi).filter(([, v]) => v.total).map(([t, v]) => `${t.toUpperCase()} ${v.open} open${v.overdue ? `, <b>${v.overdue} overdue</b>` : ""}`).join(" · ");
    info(`<div>${k}</div>` + d.records.map((x) => `<div class="note"><a href="#" data-fld="${esc(x.id)}">${esc(x.id)}</a> ${esc(x.title)} · ${esc(x.status)}${x.overdue ? ` · <b>${x.days_overdue} d overdue</b>` : ""}</div>`).join(""));
    $("#fldInfo").querySelectorAll("[data-fld]").forEach((el) => { el.onclick = (e) => { e.preventDefault(); show(el.dataset.fld); }; });
  }
  async function show(id) {
    const r = await run("field_get", { id }, { quiet: true }); if (!r.ok) return; const x = r.data;
    const refs = x.contract_refs?.length ? `<div class="note">Contract: ${x.contract_refs.map((c) => `${esc(c.clause)} ${esc(c.title)}`).join("; ")}</div>` : "";
    const pre = x.prerequisites ? x.prerequisites.map((p, i) => `<div class="note"><label><input type="checkbox" data-pre="${i}" ${p.confirmed ? "checked" : ""}> ${esc(p.item)}</label></div>`).join("") : "";
    const conf = x.conflicts?.length ? x.conflicts.map((c) => `<div class="note">${c.blocking ? "✕" : "!"} ${esc(c.reason)} (${esc(c.permit)})</div>`).join("") : "";
    const steps = (NEXT[x.type][x.status] || []).map(([to, label]) => `<button class="btn" data-to="${to}">${label}</button>`).join("");
    info(`<div><b>${esc(x.id)}</b> ${esc(x.title)} · ${esc(x.status)}${x.revision ? ` · rev ${x.revision}` : ""}${x.review_code ? ` · code ${x.review_code}` : ""}</div><div class="note">${esc(x.description)}</div>
      <div class="note">Raised by ${esc(x.raised_by)} on ${esc(x.raised)} · due ${esc(x.due)}${x.assigned_to ? ` · to ${esc(x.assigned_to)}` : ""}</div>${x.responses.map((p) => `<div class="note">↳ ${esc(p.by)}: ${esc(p.text || p.code || p.result)}</div>`).join("")}
      ${refs}${pre}${conf}<div class="row" id="fldPhotos"></div><div class="row">${steps}<label class="btn" title="Take or choose a photo">Add photo<input type="file" accept="image/*" capture="environment" data-photo="1" hidden></label><button class="btn" data-qr="1">QR</button><button class="btn" data-back="1">Register</button></div><div id="fldQrOut"></div>`);
    // photos: thumbnails from this device's store
    const ph = await run("photo", { action: "list", record: id }, { quiet: true });
    if (ph.ok) for (const p of ph.data.photos) { let d = bus.blobs?.get(p.hash) || await idbGet(p.hash); if (d) bus.blobs?.set(p.hash, d);
      const el = document.createElement(d ? "img" : "span"); if (d) { el.src = `data:${p.mime};base64,${d}`; el.style.cssText = "width:72px;height:72px;object-fit:cover;border-radius:4px;margin:2px"; el.title = `${p.id} ${p.caption || ""} ${p.taken_at}`; } else { el.className = "note"; el.textContent = `${p.id} (on another device)`; } $("#fldPhotos").appendChild(el); }
    const box = $("#fldInfo");
    box.querySelectorAll("[data-pre]").forEach((cb) => { cb.onchange = async () => { const checklist = Object.fromEntries(x.prerequisites.map((p, i) => [p.item, box.querySelector(`[data-pre="${i}"]`).checked])); await run("field_record", { id, checklist, by: by() }, { quiet: true }); }; });
    box.querySelector("[data-back]").onclick = () => list();
    box.querySelector("[data-photo]").onchange = async (e) => { const f = e.target.files?.[0]; if (!f) return; const data = await shrink(f);
      const gps = await new Promise((res) => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc_m: Math.round(p.coords.accuracy) }), () => res(null), { timeout: 4000 }); });
      const r = await run("photo", { action: "attach", record: id, data, by: by(), caption: prompt("Caption (optional)", "") || "", ...(gps ? { gps } : {}) }); if (r.ok) { await idbPut(r.data.hash, data); show(id); } };
    box.querySelector("[data-qr]").onclick = async () => { const r = await run("qr", { action: "generate", target: { record: id } }); if (r.ok) $("#fldQrOut").innerHTML = `<div style="width:160px;background:#fff;padding:4px">${r.data.svg}</div><div class="note">${esc(r.data.code)} · scanning opens this record</div>`; };
    box.querySelectorAll("[data-to]").forEach((b) => { b.onclick = async () => {
      const to = b.dataset.to; const need = (NEXT[x.type][x.status] || []).find((s) => s[0] === to)?.[2]; const a = { id, to, by: by() };
      if (x.type === "rfi" && to === "open" && !x.assigned_to) { const w = prompt("Assign the RFI to", ""); if (!w) return; await run("field_record", { id, assigned_to: w, by: by() }, { quiet: true }); }
      if (need === "response") { a.response = prompt("Response"); if (!a.response) return; a.change = confirm("Does this answer change the Scope (a variation)?"); }
      if (need === "code") { a.code = (prompt("Review code: A approved, B approved with comments, C revise and resubmit, D rejected", "B") || "").toUpperCase(); a.response = prompt("Comments", "") || undefined; }
      if (need === "result") { a.result = confirm("Did the inspection pass? OK = pass, Cancel = fail") ? "pass" : "fail"; a.response = prompt("Inspection notes", "") || undefined; }
      if (need === "action") { a.root_cause = prompt("Root cause"); a.corrective_action = prompt("Corrective action"); if (!a.root_cause || !a.corrective_action) return; }
      if (need === "note") { a.note = prompt("Reason"); if (!a.note) return; }
      const t = await run("field_transition", a); if (t.ok) { if (t.data.next) toast(t.data.next); show(id); }
    }; });
  }
  // code check
  const ci = (h) => { $("#codeInfo").innerHTML = h; };
  $("#codeRun").onclick = async () => { const r = await run("code_check", { code: $("#codeSel").value }, { quiet: true }); if (!r.ok) return; const d = r.data;
    ci(`${esc(d.edition)}: <b>${d.pass} pass</b> · <b>${d.fail} fail</b> · ${d.cannot_check} cannot check` + d.results.filter((x) => x.status !== "pass").slice(0, 12).map((x) => `<div class="note">${x.status === "fail" ? "✕" : "?"} ${esc(x.clause)} ${esc(x.name || x.element)}: needs ${esc(x.required)}, has ${esc(x.found)}</div>`).join(""));
    const ids = d.results.filter((x) => x.status === "fail" && x.element).map((x) => x.element); if (ids.length) await run("isolate", { ids }, { quiet: true }); };
  $("#codeRaise").onclick = async () => { const r = await run("code_raise", { code: $("#codeSel").value, by: by() }); if (r.ok) { ci(`${r.data.raised} RFI${r.data.raised === 1 ? "" : "s"} raised for ${r.data.failed} failure${r.data.failed === 1 ? "" : "s"}${r.data.note ? ` (${esc(r.data.note)})` : ""}`); } };
  $("#codeXlsx").onclick = async () => { const r = await run("code_check", { code: $("#codeSel").value, format: "xlsx" }, { quiet: true }); if (r.ok) downloadBlob(r.data.file, new Blob([b64(r.data.base64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); };
  return { list, show };
}

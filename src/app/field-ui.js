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
      ${refs}${pre}${conf}<div class="row">${steps}<button class="btn" data-back="1">Register</button></div>`);
    const box = $("#fldInfo");
    box.querySelectorAll("[data-pre]").forEach((cb) => { cb.onchange = async () => { const checklist = Object.fromEntries(x.prerequisites.map((p, i) => [p.item, box.querySelector(`[data-pre="${i}"]`).checked])); await run("field_record", { id, checklist, by: by() }, { quiet: true }); }; });
    box.querySelector("[data-back]").onclick = () => list();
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

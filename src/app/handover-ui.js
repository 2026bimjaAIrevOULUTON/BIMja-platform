// Revit handover section of the Coordinate pane: plan the Revit work, tick what to do, approve the model, download the
// handover file for the pyRevit buttons, and load the receipt they write. Off the first load.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function installHandoverUI({ bus, run, toast, download }) {
  const list = $("#hoList"), info = $("#hoInfo"), pane = list.closest(".pane"), open = new Set();
  let dirty = true;
  const row = (t, done) => `<label class="sheet-row"><input type="checkbox" data-task="${esc(t.id)}" ${t.skip ? "" : "checked"}><span class="grow">${esc(t.title)}</span><span class="num">${done ? `${plural(done.made, "new", "new")}${done.updated ? `, ${done.updated} updated` : ""}${done.failed ? `, <b>${done.failed} failed</b>` : ""}` : t.count || ""}</span></label>${done ? done.problems.map((p) => `<div class="note">${esc(p)}</div>`).join("") : ""}`;
  const render = async () => {
    const r = await run("revit_handover_status", {}, { quiet: true }); if (!r.ok) return; dirty = false;
    const { approval, plan, receipt } = r.data, results = Object.fromEntries((receipt?.files || []).map((f) => [f.code, f]));
    list.innerHTML = (plan?.files || []).map((f) => {
      const tasks = plan.tasks.filter((t) => t.file === f.code), res = results[f.code], problems = res ? res.tasks.reduce((n, t) => n + t.problems.length, 0) + (res.error ? 1 : 0) : 0;
      const state = !res ? plural(tasks.filter((t) => !t.skip).length, "task") : !res.saved ? "not saved" : problems ? `saved, ${plural(problems, "note")}` : "saved";
      return `<details data-file="${esc(f.code)}" ${open.has(f.code) ? "open" : ""}><summary>${esc(f.filename)} <span class="note">${state}</span></summary>${res?.error ? `<div class="note warn">${esc(res.error)}</div>` : ""}${res ? `<div class="note">Shared coordinates: ${esc(res.coordinates || "not checked")}. Missing after the run: ${res.check.missing}. Moved: ${res.check.moved}.</div>` : ""}${f.fixed_shapes ? `<div class="note">${plural(f.fixed_shapes, "element")} arrive as fixed shapes, not as editable Revit elements.</div>` : ""}${tasks.map((t) => row(t, res?.tasks.find((x) => x.id === t.id))).join("")}</details>`;
    }).join("");
    const say = [];
    if (plan?.left_out) say.push(`${plural(plan.left_out, "item")} cannot go to Revit; the handover file lists them.`);
    if (!approval) say.push("Not approved yet.");
    else say.push(approval.current ? `Approved by ${approval.by}, ${new Date(approval.at).toLocaleString()}.` : `The model changed after ${approval.by} approved it. Plan and approve again.`);
    if (receipt) say.push(`${receipt.revit || "Revit"}: ${receipt.summary.files_saved} of ${plural(receipt.summary.files, "file")} saved, ${receipt.summary.made} made, ${receipt.summary.updated} updated, ${receipt.summary.failed} failed.`);
    info.textContent = say.join(" "); $("#hoFile").disabled = !(plan && approval?.current); $("#hoApprove").disabled = !!approval?.current;
  };
  const shown = () => pane.offsetParent !== null;
  const refresh = () => { dirty = true; if (shown()) render(); };
  list.addEventListener("toggle", (e) => { const f = e.target.dataset?.file; if (f) open[e.target.open ? "add" : "delete"](f); }, true);
  list.onchange = async (e) => { const id = e.target.dataset.task; if (!id) return; const r = await run("revit_handover_task", { id, skip: !e.target.checked }); if (!r.ok) toast(r.refusals[0].message); render(); };
  $("#hoPlan").onclick = async () => { const r = await run("revit_handover_plan", { split: $("#hoSplit").value }); toast(r.ok ? r.data.warnings[0] || `${plural(r.data.files.length, "Revit file")}, ${plural(r.data.tasks.length, "task")}` : r.refusals[0].message); render(); };
  $("#hoApprove").onclick = async () => { const by = $("#hoBy").value.trim(); if (!by) { toast("Enter your name to approve the model"); $("#hoBy").focus(); return; } const r = await run("revit_handover_approve", { by }); toast(r.ok ? "Model approved for Revit" : r.refusals[0].message); render(); };
  $("#hoFile").onclick = async () => { const r = await run("revit_handover_file", {}); if (r.ok) download(r.data.filename, r.data.content, "application/json"); else toast(r.refusals[0].message); };
  $("#hoReceipt").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; const r = await run("revit_handover_receipt", { receipt: await f.text() }); toast(r.ok ? `Receipt loaded: ${r.data.files_saved} of ${r.data.files} files saved` : r.refusals[0].message); render(); };
  bus.onSettled(refresh); new IntersectionObserver(() => { if (dirty && shown()) render(); }).observe(info);
  if (shown()) render();
}

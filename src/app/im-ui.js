// Information management (ISO 19650) section of the Coordinate pane: start, audit, BEP, workbook, IDS, shared parameters.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function installIMUI({ bus, run, toast, download, downloadBlob }) {
  const info = (h) => { $("#imInfo").innerHTML = h; };
  $("#imSetup").onclick = async () => { const r = await run("im_setup", {}); if (r.ok) info(`Information standard ready (e.g. <code>${esc(r.data.example_name)}</code>) · ${r.data.requirements} requirements · ${r.data.teams} task teams. Next: level of information need, TIDPs, BEP.`); };
  $("#imAudit").onclick = async () => { const r = await run("im_audit", {}, { quiet: true }); if (!r.ok) return; const d = r.data;
    info(`Score <b>${d.score}</b>/100 · ${d.counts.high} high, ${d.counts.medium} medium, ${d.counts.low} low` + d.findings.slice(0, 10).map((f) => `<div class="note">${f.severity === "high" ? "✕" : "!"} ${esc(f.finding)} → <i>${esc(f.fix)}</i></div>`).join("")); };
  $("#imBep").onclick = async () => { const r = await run("im_bep", { stage: "pre" }); if (r.ok) download(r.data.filename, r.data.text, "text/markdown"); };
  $("#imExport").onclick = async () => { const r = await run("im_export", {}, { quiet: true }); if (r.ok) downloadBlob(r.data.filename, new Blob([b64(r.data.base64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); };
  $("#imIds").onclick = async () => { const r = await run("im_ids", {}, { quiet: true }); if (r.ok) download(r.data.filename, r.data.text, "application/xml"); };
  $("#imParams").onclick = async () => { const r = await run("im_shared_parameters", {}, { quiet: true }); if (r.ok) download(r.data.filename, r.data.text, "text/plain"); };
  return { info };
}

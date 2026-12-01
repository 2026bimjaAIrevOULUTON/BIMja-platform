// Revit section of the Coordinate pane: pair with the BIMja Bridge add-in, send the model, build families, see status.
// The pairing address can also arrive in the link the add-in opens: …#revit=ws://127.0.0.1:<port>/<token>
import { connectRevit, PAIR_RE } from "../revit/link.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function installRevitUI({ bus, run, toast }) {
  const info = (link) => {
    const l = link || bus.revitLink; const s = bus.extra.revit || {};
    if (!l) { $("#revitInfo").textContent = "Not connected."; return; }
    const pending = (s.outbox || []).length, fails = (l.errors || []).filter((e) => e.error).length;
    $("#revitInfo").innerHTML = l.connected
      ? `Connected to <b>${esc(l.revit || "Revit")}</b>${l.document ? ` · ${esc(l.document)}` : ""} · ${pending} waiting · ${Object.keys(s.ids || {}).length} linked elements${fails ? ` · <span class="warn">${fails} failed (Status)</span>` : ""}`
      : `Disconnected${l.errors?.length ? `: ${esc(l.errors[l.errors.length - 1].error || "")}` : ""}.`;
  };
  const connect = (url) => {
    try { bus.revitLink?.close?.(); connectRevit(bus, url.trim(), { onStatus: (l) => { info(l); if (l.connected && l.revit) toast(`Revit connected: ${l.revit}`); } }); $("#revitInfo").textContent = "Connecting…"; }
    catch (e) { toast(e.message); }
  };
  $("#revitConnect").onclick = () => connect($("#revitPair").value);
  $("#revitPair").onkeydown = (e) => { if (e.key === "Enter") connect($("#revitPair").value); };
  $("#revitSync").onclick = async () => { const r = await run("revit_sync", {}); if (r.ok) toast(`${r.data.queued} operations for Revit${r.data.connected ? "" : " (they wait until the bridge connects)"}${r.data.skipped.length ? ` · ${r.data.skipped.length} skipped` : ""}`); info(); };
  $("#revitStatus").onclick = async () => {
    const r = await run("revit_bridge", { outbox: true }, { quiet: true }); if (!r.ok) return; const d = r.data;
    const fails = (bus.revitLink?.errors || []).slice(-8).map((e) => `<div class="note">${e.error ? "✕" : "!"} ${esc(e.bimja_id || "")} ${esc(e.error || (e.warning || []).join("; "))}</div>`).join("");
    $("#revitInfo").innerHTML = `${d.connected ? `Connected to <b>${esc(d.revit || "Revit")}</b>` : "Not connected"} · ${d.outbox} queued · ${d.linked_elements} linked · catalogue: ${d.catalogue.categories} categories, ${d.catalogue.combinations} combinations${d.catalogue.scanned ? " (scanned from Revit)" : ""}${fails}`;
  };
  const fams = () => { const sel = $("#revitFamily"), cur = sel.value; sel.innerHTML = `<option value="">Build a Revit family…</option>${Object.keys(bus.model.data.families || {}).map((n) => `<option>${esc(n)}</option>`).join("")}`; sel.value = cur; };
  $("#revitFamily").onfocus = fams; fams();
  $("#revitFamilyBuild").onclick = async () => { const f = $("#revitFamily").value; if (!f) { toast("Choose a BIMja family first"); return; } const r = await run("revit_family_build", { family: f }); if (r.ok) toast(`${f}: ${r.data.report.note}`); info(); };
  bus.on((ev) => { if (ev.type === "applied" && /^revit_/.test(ev.entry?.name || "")) info(); });
  const m = location.hash.match(/revit=(ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/[\w-]+)/);
  if (m && PAIR_RE.test(m[1])) { history.replaceState(null, "", location.pathname + location.search); $("#revitPair").value = m[1]; connect(m[1]); }
  return { info };
}

// Project controls section of the 4D pane: baseline, cost loading, progress, CPM, DCMA check, EVM, delay risk, dashboard.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const n2 = (v) => (v == null ? "–" : (+v).toFixed(2));

export function installControlsUI({ bus, run, download, downloadBlob }) {
  const info = (h) => { $("#ctlInfo").innerHTML = h; };
  const dd = () => $("#ctlDate").value || undefined;
  if (!$("#ctlDate").value) $("#ctlDate").value = bus.extra.controls?.data_date || new Date().toISOString().slice(0, 10);
  $("#calSave").onclick = async () => {
    const preset = $("#calPreset").value; const hol = $("#calHol").value.split(/[,\s]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
    const yr = +(($("#ctlDate").value || new Date().toISOString()).slice(0, 4));
    const r = await run("calendar", { id: "project", preset, holidays: hol, ...($("#calUae").checked && preset !== "24x7" ? { uae_midday_break: [yr, yr + 1] } : { exceptions: [] }), default: true });
    if (r.ok) info(`Project calendar: ${esc(r.data.name)} · ${r.data.hours_per_day} h/day · ${r.data.holidays} holiday${r.data.holidays === 1 ? "" : "s"}${r.data.exceptions.length ? ` · ${r.data.exceptions.map(esc).join(", ")}` : ""}. Critical path, float and risk now count working time.`);
  };
  $("#calAssign").onclick = async () => { const id = $("#actPick")?.value; if (!id) return info("Pick an activity in the 4D list first.");
    const t = bus.extra.time; if (!t?.calendars?.continuous) { const c = await run("calendar", { id: "continuous", preset: "24x7" }); if (!c.ok) return; }
    const r = await run("calendar_assign", { calendar: "continuous", activities: [id] }); if (r.ok) info(`${esc(id)} now runs 24/7 (e.g. curing); other activities keep the project calendar.`); };
  $("#calInfo").onclick = async () => { const r = await run("calendars", {}); if (!r.ok) return; const d = r.data;
    info(d.calendars.length ? d.calendars.map((c) => `<b>${esc(c.id)}</b>${c.default ? " (project)" : ""}: ${esc(c.name)}, ${c.hours_per_day} h/day, ${c.activities} activities${c.holidays ? `, ${c.holidays} holidays` : ""}`).join("<br>") : "No calendars yet: the schedule runs 24/7. Choose one and press Set calendar."); };
  $("#ctlBaseline").onclick = async () => { const r = await run("schedule_baseline", { replace: true, name: "BL1" }); if (r.ok) info(`Baseline <b>${esc(r.data.baseline)}</b>: ${r.data.activities} activities, finish ${esc(r.data.finish)}`); };
  $("#ctlBudget").onclick = async () => { const r = await run("budget", { from_estimate: true }); if (r.ok) info(`Budget ${Number(r.data.budget).toLocaleString()} ${esc(r.data.currency || "")} on ${r.data.activities_loaded} activities · ${esc(r.data.note)}`); };
  $("#ctlProgress").onclick = async () => {
    const id = $("#actPick")?.value; const u = { activity: id };
    if ($("#ctlPct").value !== "") u.percent = +$("#ctlPct").value; if ($("#ctlCost").value !== "") u.actual_cost = +$("#ctlCost").value;
    const r = await run("progress", { data_date: dd(), ...(id && (u.percent != null || u.actual_cost != null) ? { updates: [u] } : {}) });
    if (r.ok) info(`Data date ${esc(r.data.data_date)}${r.data.updated.length ? ` · ${esc(r.data.updated[0].activity)} at ${r.data.updated[0].percent}%` : ""}${r.data.period ? ` · EV ${Math.round(r.data.period.EV).toLocaleString()} / PV ${Math.round(r.data.period.PV).toLocaleString()}` : ""}`);
  };
  $("#ctlCpm").onclick = async () => { const r = await run("cpm", { data_date: dd() }, { quiet: true }); if (!r.ok) return; const d = r.data; const by = new Map(d.activities.map((a) => [a.id, a]));
    info(`Forecast finish <b>${esc(d.finish)}</b> · ${d.critical.length} critical ${d.critical.length === 1 ? "activity" : "activities"}<div class="note">Driving path: ${d.driving_path.map((id) => esc(by.get(id).name || id)).join(" → ")}</div>`);
    const els = d.critical.flatMap((id) => bus.extra.time.activities[id]?.elements || []); if (els.length) await run("isolate", { ids: els }, { quiet: true }); };
  $("#ctlCheck").onclick = async () => { const r = await run("schedule_check", { data_date: dd() }, { quiet: true }); if (!r.ok) return; const d = r.data;
    info(`DCMA 14-point: <b>${d.passed}/${d.assessed}</b> passed` + d.checks.filter((c) => c.pass === false).map((c) => `<div class="note">✕ ${c.n}. ${esc(c.check)}: ${c.value != null ? n2(c.value) : `${c.count}${c.total ? "/" + c.total : ""}`} (${esc(c.threshold)})</div>`).join("")); };
  $("#ctlEvm").onclick = async () => { const r = await run("evm", { data_date: dd() }, { quiet: true }); if (!r.ok) return; const d = r.data;
    info(`SPI <b>${n2(d.SPI)}</b> · CPI <b>${n2(d.CPI)}</b> · SPI(t) ${n2(d.earned_schedule.SPI_t)}<div class="note">EV ${Math.round(d.EV).toLocaleString()} · PV ${Math.round(d.PV).toLocaleString()} · AC ${Math.round(d.AC).toLocaleString()} · EAC ${d.EAC == null ? "–" : Math.round(d.EAC).toLocaleString()} ${esc(d.currency || "")}</div>${d.warnings.map((w) => `<div class="note">${esc(w)}</div>`).join("")}`); };
  $("#ctlRisk").onclick = async () => { const r = await run("delay_risk", { data_date: dd() }, { quiet: true }); if (!r.ok) return; const d = r.data;
    info(`Finish P50 ${esc(d.p50)} · P80 <b>${esc(d.p80)}</b> · P90 ${esc(d.p90)}${d.probability_on_time != null ? ` · ${Math.round(d.probability_on_time * 100)}% chance of the baseline finish` : ""}` + d.activities.slice(0, 5).map((a) => `<div class="note">${a.score} · ${esc(a.name || a.id)}: ${esc(a.reasons.slice(0, 2).join("; "))}</div>`).join("")); };
  $("#ctlReport").onclick = async () => { const r = await run("controls_report", { format: "html", data_date: dd() }, { quiet: true }); if (r.ok) download(r.data.file, r.data.html, "text/html"); };
  $("#ctlXlsx").onclick = async () => { const r = await run("controls_report", { format: "xlsx", data_date: dd() }, { quiet: true }); if (r.ok) downloadBlob(r.data.file, new Blob([b64(r.data.base64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); };
  // quantity surveying
  const qi = (h) => { $("#qsInfo").innerHTML = h; };
  $("#qsBoq").onclick = async () => { const r = await run("boq", {}, { quiet: true }); if (!r.ok) return; const d = r.data;
    qi(`BOQ ${Number(d.total).toLocaleString()} ${esc(d.currency || "")} · ${d.items} item${d.items === 1 ? "" : "s"} in ${d.bills.length} work section${d.bills.length === 1 ? "" : "s"}${d.unpriced.length ? ` · ${d.unpriced.length} unpriced` : ""}` + d.bills.map((B) => `<div class="note">${B.section} ${esc(B.title)}: ${Number(B.total).toLocaleString()}</div>`).join("") + d.notes.slice(2).map((n) => `<div class="note">${esc(n)}</div>`).join("")); };
  $("#qsBoqXlsx").onclick = async () => { const r = await run("boq", { format: "xlsx" }, { quiet: true }); if (r.ok) downloadBlob(r.data.file, new Blob([b64(r.data.base64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); };
  $("#qsVal").onclick = async () => { const r = await run("valuation", { date: dd(), retention_percent: +$("#qsRet").value }); if (!r.ok) return; const v = r.data;
    qi(`Valuation ${v.number} at ${esc(v.date)}: gross ${Number(v.gross).toLocaleString()} − retention ${Number(v.retention).toLocaleString()} − previous ${Number(v.previously_certified).toLocaleString()} = <b>${Number(v.amount_due).toLocaleString()} ${esc(v.currency || "")}</b> due · ${Math.round((v.percent_complete || 0) * 100)}% of the contract sum${v.variations.length ? ` · ${v.variations.length} variations` : ""}`); };
  $("#qsValXlsx").onclick = async () => { const l = await run("valuations", {}, { quiet: true }); const n = l.ok && l.data.valuations.at(-1)?.number; if (!n) { qi("No valuation yet."); return; } const r = await run("valuations", { number: n, format: "xlsx" }, { quiet: true }); if (r.ok) downloadBlob(r.data.file, new Blob([b64(r.data.base64)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })); };
  // analytics export
  const ex = async (mode) => { const r = await run("analytics_export", { mode }); if (!r.ok) return; downloadBlob(r.data.filename, new Blob([b64(r.data.base64)], { type: "application/zip" }));
    const ch = Object.entries(r.data.counts).map(([t, c]) => (mode === "full" ? (c.rows ? `${t} ${c.rows}` : "") : c.insert + c.update + c.delete ? `${t} +${c.insert} ~${c.update} −${c.delete}` : "")).filter(Boolean);
    $("#anInfo").innerHTML = `${mode === "full" ? "Full" : "Delta"} export: ${ch.length ? esc(ch.join(" · ")) : "no changes"}`; };
  $("#anFull").onclick = () => ex("full"); $("#anDelta").onclick = () => ex("delta");
  return { info };
}

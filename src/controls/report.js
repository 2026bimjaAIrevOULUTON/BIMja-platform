// Project controls dashboard: one self-contained HTML page (no scripts, prints cleanly) and an XLSX workbook.
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = (n, d = 0) => (n == null || !Number.isFinite(+n) ? "–" : (+n).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d }));
const idx = (n) => (n == null ? "–" : (+n).toFixed(2));
const DAY = 86400000; const ms = (s) => Date.parse(String(s).slice(0, 10) + "T00:00:00Z");
const days = (a, b) => (a && b ? Math.round((ms(a) - ms(b)) / DAY) : null);

function sCurve(E, cur) {
  if (!E || E.error || !E.curve?.length) return `<p class="muted">S-curve needs a cost-loaded schedule and a data date.</p>`;
  const W = 960, H = 280, L = 70, Rm = 40, T = 16, B = 30; const pts = E.curve;
  const t0 = ms(pts[0].date), t1 = Math.max(ms(pts[pts.length - 1].date), ...(E.history || []).map((h) => ms(h.date)), ms(E.data_date));
  const vmax = Math.max(E.BAC, ...(E.history || []).flatMap((h) => [h.AC, h.EV])) * 1.05 || 1;
  const X = (d) => L + ((ms(d) - t0) / (t1 - t0 || 1)) * (W - L - Rm), Y = (v) => H - B - (v / vmax) * (H - T - B);
  const line = (arr, k) => arr.map((p, i) => `${i ? "L" : "M"}${X(p.date).toFixed(1)},${Y(p[k]).toFixed(1)}`).join("");
  const hist = (E.history || []).length ? E.history : [{ date: E.data_date, EV: E.EV, AC: E.AC }];
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${L}" x2="${W - Rm}" y1="${Y(vmax * f)}" y2="${Y(vmax * f)}" class="grid"/><text x="${L - 6}" y="${Y(vmax * f) + 4}" text-anchor="end">${num(vmax * f)}</text>`).join("");
  const xt = [0, 0.5, 1].map((f) => { const d = new Date(t0 + f * (t1 - t0)).toISOString().slice(0, 10); return `<text x="${X(d)}" y="${H - 10}" text-anchor="${f === 0 ? "start" : f === 1 ? "end" : "middle"}">${d}</text>`; }).join("");
  const dots = (k, c) => hist.map((p) => `<circle cx="${X(p.date)}" cy="${Y(p[k])}" r="3.5" class="${c}"/>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="S-curve: planned value, earned value and actual cost (${esc(cur || "")})">${ticks}${xt}
<line x1="${X(E.data_date)}" x2="${X(E.data_date)}" y1="${T}" y2="${H - B}" class="dd"/><text x="${X(E.data_date) - 4}" y="${T + 10}" text-anchor="end" class="ddl">Data date ${esc(E.data_date)}</text>
<path d="${line(pts, "PV")}" class="pv"/><path d="${line(hist, "EV")}" class="ev"/><path d="${line(hist, "AC")}" class="ac"/>${dots("EV", "evd")}${dots("AC", "acd")}</svg>
<div class="legend"><span class="k pv"></span>Planned value (baseline) <span class="k ev"></span>Earned value <span class="k ac"></span>Actual cost</div>`;
}

export function controlsHtml(d) {
  const { cpm: C, dcma: Q, evm: E, risk: R } = d; const cur = d.currency || "";
  const ev = E && !E.error ? E : null;
  const slip = R.baseline_finish ? days(C.finish, R.baseline_finish) : null;
  const tile = (label, value, sub = "", state = "") => `<div class="tile ${state}"><div class="lab">${esc(label)}</div><div class="val">${value}</div><div class="sub">${sub}</div></div>`;
  const st = (v, good = 0.95, warn = 0.9) => (v == null ? "" : v >= good ? "ok" : v >= warn ? "warn" : "bad");
  const tiles = [
    tile("Data date", esc(d.data_date || "not set"), d.baseline ? `Baseline ${esc(d.baseline)}` : "No baseline"),
    tile("Forecast finish", esc(C.finish), slip == null ? "" : slip > 0 ? `${slip} days after baseline` : slip < 0 ? `${-slip} days ahead of baseline` : "On baseline", slip == null ? "" : slip > 0 ? "bad" : "ok"),
    tile("P80 finish", esc(R.p80), (R.slip_days?.p80 ? `${R.slip_days.p80 > 0 ? "+" : ""}${R.slip_days.p80} d on the forecast · ` : "") + (R.probability_on_time == null ? `${R.iterations} simulations` : `${Math.round(R.probability_on_time * 100)}% chance of baseline finish`)),
    tile("SPI / SPI(t)", ev ? `${idx(ev.SPI)} / ${idx(ev.earned_schedule.SPI_t)}` : "–", ev ? `SV ${num(ev.SV)} ${esc(cur)}` : "Not cost-loaded", ev ? st(ev.SPI) : ""),
    tile("CPI", ev ? idx(ev.CPI) : "–", ev ? `EAC ${num(ev.EAC)} ${esc(cur)}` : "", ev ? st(ev.CPI) : ""),
    tile("DCMA 14-point", `${Q.passed} / ${Q.assessed}`, "checks passed", Q.passed === Q.assessed ? "ok" : Q.passed >= Q.assessed - 2 ? "warn" : "bad"),
  ].join("");
  const name = new Map(C.activities.map((a) => [a.id, a]));
  const cp = C.driving_path.map((id) => { const a = name.get(id); return `<tr><td>${esc(a.code)}</td><td>${esc(a.name)}</td><td>${a.early_start}</td><td>${a.early_finish}</td><td class="n">${a.remaining_days}</td><td class="n">${Math.round(a.percent * 100)}%</td></tr>`; }).join("");
  const dc = Q.checks.map((c) => `<tr><td class="n">${c.n}</td><td>${esc(c.check)}</td><td class="n">${c.value != null ? idx(c.value) : c.n === 12 ? (c.finish_moved_days ?? "–") + " d" : `${c.count}${c.total ? ` / ${c.total}` : ""}`}</td><td>${esc(c.threshold)}</td><td><span class="pill ${c.pass == null ? "na" : c.pass ? "ok" : "bad"}">${c.pass == null ? "Not assessed" : c.pass ? "Pass" : "Fail"}</span>${c.note ? ` <span class="muted">${esc(c.note)}</span>` : ""}</td></tr>`).join("");
  const rk = R.activities.slice(0, 12).map((a) => `<tr><td>${esc(a.code)}</td><td>${esc(a.name)}</td><td><span class="pill ${a.level === "high" ? "bad" : a.level === "medium" ? "warn" : "ok"}">${a.score}</span></td><td class="n">${a.total_float_days ?? "–"}</td><td class="n">${Math.round(a.criticality_index * 100)}%</td><td>${esc(a.reasons.join("; "))}</td></tr>`).join("");
  const grp = ev ? ev.groups.map((g) => `<tr><td>${esc(g.group)}</td><td class="n">${num(g.BAC)}</td><td class="n">${num(g.PV)}</td><td class="n">${num(g.EV)}</td><td class="n">${num(g.AC)}</td><td class="n">${idx(g.SPI)}</td><td class="n">${idx(g.CPI)}</td></tr>`).join("") : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Project controls – ${esc(d.project)}</title><style>
:root{--ink:#17202a;--mut:#5d6d7e;--line:#dfe4ea;--bg:#f6f7f9;--acc:#1f5f8b;--ok:#1e7a4c;--warn:#a86400;--bad:#b3261e}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg)}
header{background:#fff;border-bottom:1px solid var(--line);padding:18px 24px}h1{font-size:20px;margin:0}header p{margin:4px 0 0;color:var(--mut)}
main{padding:20px 24px;max-width:1200px;margin:auto}h2{font-size:15px;margin:0 0 10px}section{background:#fff;border:1px solid var(--line);border-radius:8px;padding:16px;margin-bottom:16px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px}.tile{background:#fff;border:1px solid var(--line);border-left:4px solid var(--line);border-radius:8px;padding:12px}
.tile.ok{border-left-color:var(--ok)}.tile.warn{border-left-color:var(--warn)}.tile.bad{border-left-color:var(--bad)}.lab{color:var(--mut);font-size:12px;text-transform:uppercase;letter-spacing:.04em}.val{font-size:20px;font-weight:600;margin-top:2px}.sub{color:var(--mut);font-size:12px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:900px){.grid2{grid-template-columns:1fr}}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--mut);font-weight:600;font-size:12px}td.n,th.n{text-align:right;white-space:nowrap}
.pill{display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;font-weight:600}.pill.ok{background:#e3f3ea;color:var(--ok)}.pill.warn{background:#fbefdc;color:var(--warn)}.pill.bad{background:#fbe4e2;color:var(--bad)}.pill.na{background:#eef0f3;color:var(--mut)}
.muted{color:var(--mut)}svg{width:100%;height:auto;font-size:11px;fill:var(--mut)}.grid{stroke:var(--line)}.pv{fill:none;stroke:var(--acc);stroke-width:2}.ev{fill:none;stroke:var(--ok);stroke-width:2}.ac{fill:none;stroke:var(--bad);stroke-width:2;stroke-dasharray:5 3}
.evd{fill:var(--ok)}.acd{fill:var(--bad)}.dd{stroke:var(--ink);stroke-dasharray:3 3}.ddl{fill:var(--ink)}.legend{color:var(--mut);font-size:12px;margin-top:6px}.k{display:inline-block;width:18px;height:3px;margin:0 6px 3px 12px;vertical-align:middle}.k.pv{background:var(--acc)}.k.ev{background:var(--ok)}.k.ac{background:var(--bad)}
footer{color:var(--mut);font-size:12px;padding:0 24px 24px;max-width:1200px;margin:auto}@media print{body{background:#fff}section,.tile{break-inside:avoid}}
</style></head><body><header><h1>Project controls – ${esc(d.project)}</h1><p>${esc(d.schedule || "Schedule")} · data date ${esc(d.data_date || "not set")} · ${C.activities.length} activities · generated by BIMja</p></header><main>
<div class="tiles">${tiles}</div>
<section><h2>Cost and schedule performance</h2>${sCurve(ev, cur)}${ev ? `<p class="muted">BAC ${num(ev.BAC)} · PV ${num(ev.PV)} · EV ${num(ev.EV)} · AC ${num(ev.AC)} ${esc(cur)} · ETC ${num(ev.ETC)} · VAC ${num(ev.VAC)} · TCPI ${idx(ev.TCPI)} · earned-schedule forecast ${esc(ev.earned_schedule.forecast_finish || "–")}</p>${ev.warnings.map((w) => `<p class="muted">Note: ${esc(w)}</p>`).join("")}` : E?.error ? `<p class="muted">${esc(E.error)}</p>` : ""}</section>
<div class="grid2"><section><h2>Driving critical path</h2><table><thead><tr><th>Code</th><th>Activity</th><th>Start</th><th>Finish</th><th class="n">Rem. d</th><th class="n">Done</th></tr></thead><tbody>${cp || `<tr><td colspan="6" class="muted">All activities complete</td></tr>`}</tbody></table></section>
<section><h2>Delay risk</h2><p class="muted">Finish P50 ${esc(R.p50)} · P80 ${esc(R.p80)} · P90 ${esc(R.p90)} (deterministic ${esc(R.deterministic_finish)}).</p><table><thead><tr><th>Code</th><th>Activity</th><th>Score</th><th class="n">Float d</th><th class="n">Critical</th><th>Why</th></tr></thead><tbody>${rk}</tbody></table></section></div>
<section><h2>Schedule quality: DCMA 14-point assessment</h2><table><thead><tr><th class="n">#</th><th>Check</th><th class="n">Result</th><th>Threshold</th><th>Status</th></tr></thead><tbody>${dc}</tbody></table></section>
${grp ? `<section><h2>Earned value by WBS</h2><table><thead><tr><th>WBS</th><th class="n">BAC</th><th class="n">PV</th><th class="n">EV</th><th class="n">AC</th><th class="n">SPI</th><th class="n">CPI</th></tr></thead><tbody>${grp}</tbody></table></section>` : ""}
</main><footer>Basis: ${esc(C.basis)}. DCMA thresholds as published; the 44-day checks use calendar days. Delay risk: ${esc(R.assumptions)}. Outputs support the planner's judgement and must be reviewed by the responsible planner before issue.</footer></body></html>`;
}

export function controlsSheets(d) {
  const { cpm: C, dcma: Q, evm: E, risk: R } = d; const ev = E && !E.error ? E : null;
  const sum = [["Item", "Value"], ["Project", d.project], ["Data date", d.data_date || ""], ["Baseline", d.baseline || ""], ["Forecast finish (CPM)", C.finish], ["Baseline finish", R.baseline_finish || ""],
    ["P50 finish", R.p50], ["P80 finish", R.p80], ["P90 finish", R.p90], ["Probability of baseline finish", R.probability_on_time ?? ""], ["DCMA checks passed", `${Q.passed}/${Q.assessed}`]];
  if (ev) for (const k of ["BAC", "PV", "EV", "AC", "SV", "CV", "SPI", "CPI", "EAC", "ETC", "VAC", "TCPI"]) sum.push([k, ev[k] ?? ""]);
  if (ev) sum.push(["SPI(t)", ev.earned_schedule.SPI_t ?? ""], ["Earned-schedule forecast finish", ev.earned_schedule.forecast_finish || ""]);
  sum.push(["Basis", C.basis]);
  const sheets = [{ name: "Summary", rows: sum },
    { name: "CPM", rows: [["ID", "Code", "Activity", "State", "% complete", "Early start", "Early finish", "Late start", "Late finish", "Duration d", "Remaining d", "Total float d", "Free float d", "Critical"],
      ...C.activities.map((a) => [a.id, a.code, a.name, a.state, a.percent, a.early_start, a.early_finish, a.late_start, a.late_finish, a.duration_days, a.remaining_days, a.total_float_days ?? "", a.free_float_days ?? "", a.critical ? "Yes" : ""])] },
    { name: "DCMA 14", rows: [["#", "Check", "Count", "Total", "Percent", "Value", "Threshold", "Status", "Activities / links"], ...Q.checks.map((c) => [c.n, c.check, c.count ?? "", c.total ?? "", c.percent ?? "", c.value ?? c.finish_moved_days ?? "", c.threshold, c.pass == null ? "Not assessed" : c.pass ? "Pass" : "Fail", (c.ids || []).join(", ")])] },
    { name: "Delay risk", rows: [["Code", "Activity", "Score", "Level", "Criticality index", "Total float d", "Forecast finish", "Reasons"], ...R.activities.map((a) => [a.code, a.name, a.score, a.level, a.criticality_index, a.total_float_days ?? "", a.forecast_finish, a.reasons.join("; ")])] }];
  if (ev) { sheets.push({ name: "EVM by WBS", rows: [["WBS", "BAC", "PV", "EV", "AC", "SV", "CV", "SPI", "CPI"], ...ev.groups.map((g) => [g.group, g.BAC, g.PV, g.EV, g.AC, g.SV, g.CV, g.SPI ?? "", g.CPI ?? ""])] });
    sheets.push({ name: "S-curve", rows: [["Date", "PV (baseline)", "EV", "AC"], ...ev.curve.map((p) => [p.date, p.PV, ev.history.find((h) => h.date === p.date)?.EV ?? "", ev.history.find((h) => h.date === p.date)?.AC ?? ""]), ...ev.history.filter((h) => !ev.curve.some((p) => p.date === h.date)).map((h) => [h.date, h.PV, h.EV, h.AC])] }); }
  return sheets;
}

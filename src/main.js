import { createApi, openModel, webifc } from "./ifc.js";
import { readIfcGeoref } from "./geo/geo.js";
import { installGeoTwin } from "./app/geotwin-ui.js";
import { installTime } from "./app/time-ui.js";
import { installCostUI } from "./app/cost-ui.js";
const landmarks = () => import("./app/landmarks.js"); // the sample buildings, off the first load
import { installDocsUI } from "./app/docs-ui.js";
import { siteForIfc } from "./site/commands.js";
import { installSiteUI } from "./app/site-ui.js";
import { northOf } from "./app/north-ui.js";
import { installSimUI } from "./app/sim-ui.js";
import { installTeamUI } from "./app/team-ui.js";
import { installRevitUI } from "./app/revit-ui.js";
import { installIMUI } from "./app/im-ui.js";
import { installControlsUI } from "./app/controls-ui.js";
import { installFieldUI } from "./app/field-ui.js";
import { installScanUI } from "./app/scan-ui.js";
import { installSheetUI, installPdfUI } from "./app/sheet-ui.js";
import { installOfflineUI } from "./app/offline-ui.js";
import { DEFAULT_RULES, runCheck, quantities, toCSV } from "./rules.js";
import { Viewer } from "./viewer.js";
import { REGISTRY } from "./commands/registry.js";
import { Bus } from "./core/bus.js";
import { installCore, describeModel } from "./core/handlers.js";
import { buildAuthored } from "./author/build3d.js";
import { initSessionUI } from "./app/session-ui.js";
import { initPlan } from "./app/plan.js";
import { exportIFC } from "./author/ifc-export.js";
import { authoredRecords } from "./author/records.js";
import { installCoordination } from "./app/coord-ui.js";
const kernelReady = import("./author/kernel.js").then((k) => k.loadKernel()).catch((e) => console.warn("geometry kernel unavailable:", e.message)); // booleans/arches; lazy, off the first paint
window.__bimjaKernel = kernelReady;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const BASE = new URL(".", location.href).href;

const state = { api: null, model: null, fileName: "", check: null, qto: null, selected: null, ruleFilter: null };
// Register before WebGL startup so a failed renderer still counts as a visit.
const bus = installCore(new Bus());
// The page can finish loading before this module runs (its imports await the geometry kernel), so "load" may already have fired.
const afterLoad = (fn) => { if (document.readyState === "complete") fn(); else addEventListener("load", fn); };
afterLoad(() => import("./app/usage.js").then((m) => m.installUsage(bus)).catch(() => {})); // anonymous usage stats, lazy; see public/privacy.html
const startStatus = () => import("./app/status-ui.js").then((m) => { window.bimjaStatus = m.installStatusUI(); }).catch((e) => console.warn("status panel unavailable:", e.message)); // live updates, repository status and feature requests, lazy
afterLoad(startStatus);
// A thrown entry module also breaks lazy chunks that import its shared exports.
let viewer;
try {
  viewer = new Viewer($("#canvas"));
} catch (error) {
  console.error("BIMja could not start the 3D viewer", error);
  const welcome = $("#welcome");
  welcome.setAttribute("role", "alert");
  welcome.textContent = "The 3D viewer could not start. Check WebGL 2 and hardware acceleration, then reload BIMja.";
}

if (viewer) {

// ---------- loading ----------
async function api() { return (state.api ||= await createApi(BASE + "wasm/")); }
function busy(msg) { $("#loading").hidden = !msg; if (msg) $("#loadingText").textContent = msg; }

async function loadBytes(bytes, name) {
  busy(`Opening ${name}…`);
  await new Promise((r) => setTimeout(r, 30));
  try {
    const a = await api();
    if (state.model) a.CloseModel(state.model.modelID);
    const t = performance.now();
    state.model = openModel(a, bytes, (p) => ($("#loadingText").textContent = `Opening ${name}… ${Math.round(p * 100)}%`));
    state.fileName = name;
    viewer.load(state.model, (id) => state.model.index.elements.get(id)?.ifcClass);
    state.check = runCheck(state.model.index.elements);
    state.qto = quantities(state.model.index.elements);
    const els = state.model.index.elements;
    $("#meta").innerHTML = `<b>${esc(name)}</b> · ${esc(state.model.schema)} · ${els.size} elements · ${state.model.index.storeys.length} storeys · ${Math.round(performance.now() - t)} ms`;
    renderTree(); renderCheck(); renderQto(); showProps(null); $("#welcome").hidden = true;
    document.title = `${name} — BIMja`;
    const gr = readIfcGeoref(a, state.model.modelID, webifc()); state.model.georef = gr;
    if (gr?.crs && !bus.extra.geo?.crs) { const r1 = await run("crs", { epsg: gr.crs }, { actor: "human" }); if (r1.ok) await run("anchor", gr.anchor, { actor: "human" }); else toast(`Model has CRS ${gr.crs}: ${r1.refusals[0].message}`); }
    window.dispatchEvent(new CustomEvent("bimja:loaded", { detail: summary() }));
  } catch (err) {
    console.error(err);
    $("#meta").textContent = `Could not open ${name}: ${err.message || err}`;
  } finally { busy(null); }
}
async function loadUrl(url) {
  busy("Downloading model…");
  const res = await fetch(url); if (!res.ok) { busy(null); throw new Error(`HTTP ${res.status} for ${url}`); }
  await loadBytes(await res.arrayBuffer(), decodeURIComponent(url.split("/").pop().split("?")[0]).replace(/\.txt$/i, ""));
}

// ---------- model tree ----------
function renderTree(filter = "") {
  const els = [...state.model.index.elements.values()];
  const f = filter.trim().toLowerCase();
  const match = (e) => !f || [e.name, e.ifcClass, e.globalId, e.storey, e.type].some((x) => String(x || "").toLowerCase().includes(f));
  const storeys = [...state.model.index.storeys.map((s) => s.name), null];
  let html = "";
  for (const st of storeys) {
    const inSt = els.filter((e) => (e.storey || null) === st && match(e)); if (!inSt.length) continue;
    const byClass = {}; inSt.forEach((e) => (byClass[e.ifcClass] ||= []).push(e));
    html += `<details ${f ? "open" : ""} open><summary>${esc(st || "Not on a storey")}<span class="count">${inSt.length}</span></summary>`;
    for (const [cls, list] of Object.entries(byClass).sort()) {
      html += `<details ${f ? "open" : ""} style="margin-left:10px"><summary>${esc(cls)}<span class="count">${list.length}</span></summary>`;
      html += list.map((e) => `<div class="item${state.selected === e.id ? " sel" : ""}" data-id="${e.id}" title="${esc(e.globalId)}">${esc(e.name || "(no name)")}</div>`).join("");
      html += `</details>`;
    }
    html += `</details>`;
  }
  $("#tree").innerHTML = html || `<p class="note">Nothing matches.</p>`;
}
$("#search").addEventListener("input", (e) => state.model && renderTree(e.target.value));
$("#tree").addEventListener("click", (e) => { const it = e.target.closest(".item"); if (it) select(+it.dataset.id, true); });

// ---------- selection & properties ----------
function select(id, fly = false) {
  if (typeof id === "string" && !id.includes("#")) return selectAuthored(id, fly);
  window.__bimjaSelectedAuthored = null; window.__bimjaSelectedIfc = typeof id === "number" ? id : null;
  if (typeof id === "string" && id.includes("#")) { viewer.highlight([id], fly); if (fly) viewer.fit([id]); return; } // federated element
  state.selected = id;
  viewer.highlight(id ? [id] : [], fly);
  if (id && fly) viewer.fit([id]);
  showProps(id);
  document.querySelectorAll("#tree .item.sel").forEach((n) => n.classList.remove("sel"));
  if (id) document.querySelector(`#tree .item[data-id="${id}"]`)?.classList.add("sel");
}
viewer.onPick = (id) => select(id);
function selectAuthored(id, fly) {
  window.__bimjaSelectedAuthored = id; state.selected = null;
  viewer.highlight([id], fly); if (fly) viewer.fit([id]);
  bus.lock([id], "human"); // a person touching an element soft-locks it for 3 s against agent writes
  const e = bus.model.data.elements[id]; const box = $("#props"); if (!e) { box.hidden = true; return; }
  const kv = (o) => `<div class="kv">${Object.entries(o).map(([k, v]) => `<b>${esc(k)}</b><span>${esc(typeof v === "object" ? JSON.stringify(v) : v)}</span>`).join("")}</div>`;
  const level = bus.model.data.levels.find((l) => l.id === e.level);
  box.innerHTML = `<span class="x" id="closeProps">✕</span><div class="cls">${esc(e.kind)} · authored</div><h3>${esc(e.name || e.mark || e.id)}</h3>
    ${kv({ Id: e.id, Level: level ? level.name : e.level, ...(e.type ? { Type: e.type } : {}), ...(e.mark ? { Mark: e.mark } : {}), ...(e.host ? { Host: e.host } : {}), ...(e.number ? { Number: e.number } : {}) })}
    <div class="row"><button class="btn" id="propEdit">Edit (set)</button><button class="btn" id="propDelete">Delete</button></div>`;
  box.hidden = false;
  $("#closeProps").onclick = () => select(null);
  $("#propDelete").onclick = () => run("delete", { ids: [id] });
  $("#propEdit").onclick = () => ui.openPalette("set") || setTimeout(() => ($("#palArgs").value = JSON.stringify({ id, name: e.name }, null, 2)), 0);
}
function showProps(id) {
  const e = id && state.model?.index.elements.get(id); const box = $("#props");
  if (!e) { box.hidden = true; return; }
  const issues = state.check.issues.filter((i) => i.expressID === id);
  const kv = (o) => `<div class="kv">${Object.entries(o).map(([k, v]) => `<b title="${esc(k)}">${esc(k)}</b><span>${esc(typeof v === "number" ? +v.toFixed(4) : v)}</span>`).join("")}</div>`;
  box.innerHTML = `<span class="x" id="closeProps">✕</span><div class="cls">${esc(e.ifcClass)}</div><h3>${esc(e.name || "(no name)")}</h3>
    ${kv({ GlobalId: e.globalId, Storey: e.storey || "—", Type: e.type || "—", Material: e.materials.join(", ") || "—", "Express ID": e.id })}
    ${issues.length ? `<div class="set">Handover issues</div>${issues.map((i) => `<div class="chip ${i.severity}" style="margin:3px 0;display:block">${i.rule} · ${esc(i.title)}</div>`).join("")}` : ""}
    ${Object.entries(e.psets).map(([n, p]) => `<div class="set">${esc(n)}</div>${kv(p)}`).join("")}
    ${Object.entries(e.quantities).map(([n, p]) => `<div class="set">${esc(n)}</div>${kv(p)}`).join("")}`;
  box.hidden = false;
  $("#closeProps").onclick = () => select(null);
}

// ---------- handover check ----------
function renderCheck() {
  const c = state.check;
  $("#score").innerHTML = `<div class="big" style="color:${c.score >= 90 ? "var(--ok)" : c.score >= 70 ? "var(--med)" : "var(--hi)"}">${c.score}%</div>
    <div><div class="note">${c.passed}/${c.checks} checks passed on ${c.elementsChecked} elements</div>
    <div class="chips"><span class="chip high">${c.high} high</span><span class="chip medium">${c.medium} medium</span><span class="chip low">${c.low} low</span></div></div>`;
  $("#rules").innerHTML = Object.entries(c.byRule).map(([id, r]) => `<div class="rule ${r.failed ? "" : "pass"} ${state.ruleFilter === id ? "on" : ""}" data-rule="${id}">
    <span><b>${id}</b> ${esc(r.title)}</span><span class="chip ${r.failed ? r.severity : "ok"}">${r.failed ? r.failed + " fail" : "pass"}</span></div>`).join("");
  const list = c.issues.filter((i) => !state.ruleFilter || i.rule === state.ruleFilter);
  $("#issues").innerHTML = list.slice(0, 500).map((i) => `<div class="issue ${i.severity}" data-id="${i.expressID}">${esc(i.title)}<small>${esc(i.ifcClass)} · ${esc(i.name || "(no name)")} · ${esc(i.storey || "no storey")}</small></div>`).join("")
    + (list.length > 500 ? `<p class="note">…and ${list.length - 500} more (see CSV)</p>` : "");
}
$("#rules").addEventListener("click", (e) => {
  const r = e.target.closest(".rule"); if (!r) return;
  state.ruleFilter = state.ruleFilter === r.dataset.rule ? null : r.dataset.rule; renderCheck();
  const ids = state.check.issues.filter((i) => !state.ruleFilter || i.rule === state.ruleFilter).map((i) => i.expressID);
  viewer.highlight(state.ruleFilter ? ids : [], !!state.ruleFilter);
});
$("#issues").addEventListener("click", (e) => { const it = e.target.closest(".issue"); if (it) select(+it.dataset.id, true); });
$("#runCheck").onclick = () => run("check_handover", {});

// ---------- quantities ----------
function renderQto() {
  $("#qto").innerHTML = `<table><tr><th>Class</th><th>Count</th><th>Area m²</th><th>Volume m³</th><th>Length m</th></tr>${state.qto.map((r) =>
    `<tr class="click" data-cls="${esc(r.ifcClass)}"><td>${esc(r.ifcClass)}</td><td>${r.count}</td><td>${r.area_m2 || "—"}</td><td>${r.volume_m3 || "—"}</td><td>${r.length_m || "—"}</td></tr>`).join("")}</table>`;
}
$("#qto").addEventListener("click", (e) => { const tr = e.target.closest("tr.click"); if (!tr) return;
  const ids = [...state.model.index.elements.values()].filter((x) => x.ifcClass === tr.dataset.cls).map((x) => x.id); viewer.highlight(ids, true); viewer.fit(ids); });

// ---------- exports ----------
function downloadBlob(name, blob) {
  if (embedded) return toast("Downloads are blocked in this preview. Use the GitHub Pages link.");
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name.replace(/[^\w.-]+/g, "_"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast(`Downloaded ${name}`);
}
function toast(msg) { let n = document.getElementById("toast"); if (!n) { n = document.createElement("div"); n.id = "toast"; document.body.appendChild(n); }
  n.textContent = msg; n.className = "show"; clearTimeout(n._t); n._t = setTimeout(() => (n.className = ""), 2600); }
const embedded = (() => { try { return window.self !== window.top; } catch { return true; } })();
async function download(name, text, type = "text/plain") {
  if (embedded) { // sandboxed previews block downloads: copy instead
    try { await navigator.clipboard.writeText(text); toast(`${name} copied to clipboard (downloads are blocked in this preview)`); }
    catch { toast("Downloads are blocked in this preview. Open the GitHub/Cloudflare link to export."); }
    return;
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name.replace(/[^\w.-]+/g, "_"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`Downloaded ${name}`);
}
const stem = () => (state.fileName || "model").replace(/\.ifc$/i, "");
$("#csvIssues").onclick = () => state.check && download(`${stem()}-handover-issues.csv`, toCSV(state.check.issues), "text/csv");
$("#csvQto").onclick = () => state.qto && download(`${stem()}-quantities.csv`, toCSV(state.qto), "text/csv");
$("#jsonReport").onclick = () => state.check && download(`${stem()}-handover-report.json`, JSON.stringify(report(), null, 2), "application/json");
$("#htmlReport").onclick = () => state.check && download(`${stem()}-handover-report.html`, clientReport(), "text/html");
function summary() { return state.model && { file: state.fileName, schema: state.model.schema, elements: state.model.index.elements.size, storeys: state.model.index.storeys.map((s) => s.name), score: state.check.score }; }
function report() { const { issues, ...rest } = state.check; return { generatedAt: new Date().toISOString(), tool: "BIMja v0", model: summary(), check: rest, issues, quantities: state.qto }; }
function clientReport() {
  const c = state.check, img = viewer.screenshot();
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Handover review — ${esc(state.fileName)}</title><style>body{font:14px/1.5 system-ui;margin:32px;color:#111;max-width:900px}h1{margin:0}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}.high{color:#c62828}.medium{color:#b26a00}.low{color:#00838f}img{max-width:100%;border:1px solid #ddd;border-radius:8px}</style></head><body>
  <h1>BIM Model Handover Review</h1><p>Model: <b>${esc(state.fileName)}</b> (${esc(state.model.schema)}) · ${new Date().toLocaleDateString()} · Rule set: ${esc(c.ruleSet)}</p>
  <h2>Result: ${c.score}% of ${c.checks} checks passed</h2><p><span class="high">${c.high} high</span> · <span class="medium">${c.medium} medium</span> · <span class="low">${c.low} low</span> issues across ${c.elementsChecked} elements.</p>
  <img src="${img}" alt="Model view">
  <h2>Checks</h2><table><tr><th>Rule</th><th>Check</th><th>Severity</th><th>Failed</th></tr>${Object.entries(c.byRule).map(([id, r]) => `<tr><td>${id}</td><td>${esc(r.title)}</td><td class="${r.severity}">${r.severity}</td><td>${r.failed}</td></tr>`).join("")}</table>
  <h2>Issue log</h2><table><tr><th>#</th><th>Rule</th><th>Class</th><th>Element</th><th>Storey</th><th>GlobalId</th></tr>${c.issues.map((i, n) => `<tr><td>${n + 1}</td><td class="${i.severity}">${i.rule}</td><td>${esc(i.ifcClass)}</td><td>${esc(i.name)}</td><td>${esc(i.storey)}</td><td><code>${esc(i.globalId)}</code></td></tr>`).join("")}</table>
  <p style="color:#666">Prepared with BIMja. Automated checks support, and do not replace, review by the project's information manager.</p></body></html>`;
}

// ---------- tools ----------
let xr = false, spaces = false;
$("#fit").onclick = () => run("camera", {});
$("#xray").onclick = (e) => { xr = !xr; viewer.xray(xr); e.target.classList.toggle("on", xr); };
$("#spaces").onclick = (e) => { spaces = !spaces; viewer.setVisible((u) => !u.isSpace || spaces); e.target.classList.toggle("on", spaces); };
$("#showAll").onclick = () => { viewer.setVisible((u) => !u.isSpace || spaces); viewer.highlight([]); state.ruleFilter = null; state.check && renderCheck(); viewer.fit(); };
$("#section").oninput = (e) => run("section", { height: +e.target.value });
$("#shot").onclick = () => { if (embedded) return toast("Screenshots download from the GitHub/Cloudflare version"); const a = document.createElement("a"); a.href = viewer.screenshot(); a.download = `${stem()}.png`; a.click(); };
document.body.dataset.ws = "model";
// Delivery stages on the rail; each stage shows its workspaces as sub-tabs. Workspaces keep their data-tab ids, so
// anything that opens a workspace (code, agents, tests) still works and lands in the right stage.
const STAGE_TABS = { brief: ["brief"], site: ["twin", "site"], design: ["create", "model"], coordinate: ["coord"], document: ["docs"], construct: ["4d", "qto"], handover: ["check", "ops"] };
const TAB_STAGE = Object.fromEntries(Object.entries(STAGE_TABS).flatMap(([st, tabs]) => tabs.map((t) => [t, st]))); TAB_STAGE.log = "activity";
const STAGE_TITLE = { brief: "Brief", site: "Site", design: "Design", coordinate: "Coordinate", document: "Document", construct: "Construct", handover: "Handover", activity: "Activity" };
const lastTab = {};
function showTab(tab, trusted) {
  const stage = TAB_STAGE[tab] || "design"; const b = document.querySelector(`#subtabs button[data-tab="${tab}"], #logTab`);
  if (trusted && document.body.dataset.ws === tab && document.body.dataset.stage === stage && !document.body.classList.contains("panel-off") && tab === "log") { document.body.classList.toggle("panel-off"); return; }
  document.body.classList.remove("panel-off");
  if (document.body.dataset.ws === "4d" && tab !== "4d" && timeUI.date) timeUI.off(); // the 4D view belongs to the 4D workspace
  document.body.dataset.ws = tab; document.body.dataset.stage = stage; lastTab[stage] = tab; if (tab !== "docs") $("#sheetPreview").hidden = true;
  document.querySelectorAll("#tabs [data-stage]").forEach((x) => { const on = x.dataset.stage === stage; x.classList.toggle("on", on); x.setAttribute("aria-current", on ? "page" : "false"); });
  $("#logTab").classList.toggle("on", tab === "log");
  document.querySelectorAll("#subtabs button").forEach((x) => { x.hidden = TAB_STAGE[x.dataset.tab] !== stage; x.classList.toggle("on", x.dataset.tab === tab); });
  $("#subtabs").hidden = (STAGE_TABS[stage] || []).length < 2; $("#stageTitle").textContent = STAGE_TITLE[stage];
  document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.dataset.pane === tab));
}
document.addEventListener("click", (e) => {
  const st = e.target.closest("#tabs [data-stage]");
  if (st) { const stage = st.dataset.stage; if (e.isTrusted && document.body.dataset.stage === stage && !document.body.classList.contains("panel-off")) { document.body.classList.toggle("panel-off"); return; } showTab(lastTab[stage] || STAGE_TABS[stage][0], e.isTrusted); return; }
  const b = e.target.closest("button[data-tab]"); if (b) showTab(b.dataset.tab, e.isTrusted);
});
window.__bimjaShowStage = (stage) => showTab(lastTab[stage] || STAGE_TABS[stage][0]);
showTab("model");
$("#file").onchange = async (e) => { const f = e.target.files[0]; if (f) await loadBytes(await f.arrayBuffer(), f.name); e.target.value = ""; };
async function buildLandmark(id) {
  const { landmarkProject, landmarkStages } = await landmarks(); const lp = landmarkProject(id); if (!lp) return;
  if (state.model) { viewer.clear(); state.model = null; state.selected = null; $("#meta").textContent = "No model loaded."; $("#tree").innerHTML = ""; $("#props").hidden = true; }
  await kernelReady; await run("load_project", { project: lp.project });
  const r = await run("script", { commands: lp.landmark.commands });
  if (!r.ok) return toast(`Could not build ${lp.landmark.name}: ${r.refusals?.[0]?.message || "error"}`);
  const st = await run("script", { commands: landmarkStages(id) }); // location, 5D rates, 4D programme, drawing set
  if (!st.ok) toast(`Stages: ${st.refusals?.[0]?.message || "error"}`);
  $("#welcome").hidden = true; refreshAuthored(true); viewer.fit(); setTimeout(() => viewer.fit(), 150);
  const counts = {}; for (const e of Object.values(bus.model.data.elements)) counts[e.ifc_class || e.kind] = (counts[e.ifc_class || e.kind] || 0) + 1;
  $("#meta").innerHTML = `<b>${esc(lp.landmark.name)}</b> · authored · ${Object.keys(bus.model.data.elements).length} elements<br>${Object.entries(counts).map(([k, v]) => `${esc(k)} ${v}`).join(" · ")}<br><span class="note">Export IFC4 or GLB from Create; run Check, 4D or 5D on it like any model.</span>`;
  $("#credit").innerHTML = `<b>${esc(lp.landmark.name)}</b>${esc(lp.landmark.credit)} Built from ${lp.landmark.commands.length} BIMja commands.`; $("#credit").hidden = false;
  toast(`${lp.landmark.name}: ${lp.landmark.commands.length} model commands + located, costed, programmed and drawn`);
  if (st.ok) { await simUI.mapContext({ imagery: "osm", buildings: $("#ctxBuildings").checked, radius_m: id === "burj" ? 900 : 500 }); $("#simTime").value = 9; $("#simTimeLabel").textContent = "09:00"; await simUI.setSun(true); }
}
$("#sample").onchange = (e) => { const v = e.target.value; e.target.value = ""; if (!v) return; if (v.startsWith("landmark:")) buildLandmark(v.slice(9)); else { $("#credit").hidden = true; loadUrl(BASE + v); } };
document.querySelectorAll("[data-landmark]").forEach((b) => (b.onclick = () => buildLandmark(b.dataset.landmark)));
window.__bimjaBuildLandmark = buildLandmark; window.__bimjaLandmark = async (id) => (await landmarks()).landmarkProject(id); window.__bimjaStages = async (id) => (await landmarks()).landmarkStages(id);
document.querySelectorAll("[data-sample]").forEach((b) => (b.onclick = () => loadUrl(BASE + b.dataset.sample)));
let dragDepth = 0;
addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; $("#drop").hidden = false; });
addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("#drop").hidden = true; } });
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => { e.preventDefault(); dragDepth = 0; $("#drop").hidden = true; const f = e.dataTransfer.files[0]; if (f) await loadBytes(await f.arrayBuffer(), f.name); });

// ---------- command bus: the one path for people, agents and replays ----------
window.__bimjaBus = bus; window.__bimjaViewer = viewer;
const ifcSummary = () => state.model && (() => { const b = viewer.modelBox; const r = (v) => +v.toFixed(3);
  return { ...summary(), issues: { high: state.check.high, medium: state.check.medium, low: state.check.low },
    classes: Object.fromEntries(state.qto.map((q) => [q.ifcClass, q.count])),
    bbox: b ? { min: [r(b.min.x), r(b.min.y), r(b.min.z)], max: [r(b.max.x), r(b.max.y), r(b.max.z)] } : null }; })();
const need = () => { if (!state.model) throw Object.assign(new Error("No IFC model is open. Use load first."), { code: "bad_arg" }); };
bus.register("describe", () => ({ ...describeModel(bus), ifc: ifcSummary() || null, anchor: bus.extra.geo?.anchor || null,
  ...(bus.extra.geo?.crs && bus.extra.geo?.anchor ? {} : { crs_warning: "NO CRS: the model is at a local origin, not on a real location. Use crs + anchor to georeference it." }),
  twin: { sensors: Object.keys(bus.extra.twin?.sensors || {}).length, alerts: twinUI?.alerts.length || 0 } }), { kind: "read" });
bus.register("load", (a) => (a.url ? loadUrl(new URL(a.url, BASE).href) : loadBytes(a.bytes, a.name || "model.ifc")).then(() => ifcSummary()), { kind: "view" });
bus.register("check_handover", (a) => {
  const authoredOnly = !state.model; const els = authoredOnly ? authoredRecords(bus.model) : state.model.index.elements;
  const res = runCheck(els, a.rules || DEFAULT_RULES); if (!authoredOnly) { state.check = res; renderCheck(); } else renderAuthoredCheck(res); return res;
}, { kind: "read" });
bus.register("export_ifc", () => {
  if (Object.keys(bus.model.data.elements).length || !state.model) return exportIFC(bus.model, { geo: bus.extra.geo, site: siteForIfc(bus) });
  return new TextDecoder().decode(state.api.SaveModel(state.model.modelID)); // re-save the open IFC unchanged
}, { kind: "read" });
bus.register("export_gltf", async () => {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  const edges = viewer.edgesOn; if (edges) viewer.setEdges(false); // outline helpers are a display aid, not model geometry
  const glb = await new GLTFExporter().parseAsync(viewer.scene, { binary: true, onlyVisible: true }); if (edges) viewer.setEdges(true);
  let s = ""; const b = new Uint8Array(glb); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { mime: "model/gltf-binary", bytes: b.length, base64: btoa(s) };
}, { kind: "read" });
function renderAuthoredCheck(c) {
  $("#score").innerHTML = `<div class="big" style="color:${c.score >= 90 ? "var(--ok)" : c.score >= 70 ? "var(--med)" : "var(--hi)"}">${c.score}%</div><div><div class="note">Authored model: ${c.passed}/${c.checks} checks on ${c.elementsChecked} elements</div><div class="chips"><span class="chip high">${c.high} high</span><span class="chip medium">${c.medium} medium</span><span class="chip low">${c.low} low</span></div></div>`;
  $("#rules").innerHTML = Object.entries(c.byRule).map(([id, r]) => `<div class="rule ${r.failed ? "" : "pass"}"><span><b>${id}</b> ${esc(r.title)}</span><span class="chip ${r.failed ? r.severity : "ok"}">${r.failed ? r.failed + " fail" : "pass"}</span></div>`).join("");
  $("#issues").innerHTML = c.issues.map((i) => `<div class="issue ${i.severity}" data-aid="${esc(i.expressID)}">${esc(i.title)}<small>${esc(i.ifcClass)} · ${esc(i.name)} · ${esc(i.storey)}</small></div>`).join("");
}
bus.register("export_issues", () => { need(); return toCSV(state.check.issues); }, { kind: "read" });
bus.register("export_report", (a) => { need(); return a.format === "html" ? clientReport() : report(); }, { kind: "read" });
bus.register("quantity", () => { need(); return state.qto; }, { kind: "read" });
bus.register("select", (a) => { const e = typeof a.id === "string" && bus.model.data.elements[a.id] ? a.id : window.bimja.get(a.id)?.id; select(e ?? null, true); return { selected: e ?? null }; }, { kind: "view" });
bus.register("isolate", (a) => { const ids = a.ids || []; viewer.highlight(ids, ids.length > 0); if (ids.length) viewer.fit(ids); return { isolated: ids.length }; }, { kind: "view" });
bus.register("section", (a) => { const t = Math.max(0, Math.min(1, Number(a.height ?? 1))); $("#section").value = t; viewer.setSection(t); return { section: t }; }, { kind: "view" });
bus.register("camera", (a) => { viewer.chosen = true; // a view that was asked for is not replaced by the one kept across a reload
  // site: frame the imported site plan or survey (there may be no model yet); center and radius: look at a place; top: plan view, north up
  const bad = (m) => { throw Object.assign(new Error(m), { code: "bad_arg" }); }, t = viewer.controls.target, cam = viewer.camera, site = viewer.scene.getObjectByName("site");
  if (a.center && !(Array.isArray(a.center) && a.center.length > 1 && a.center.slice(0, 2).every(Number.isFinite))) bad("center is [x, y] in metres"); if (a.radius != null && !(a.radius > 0)) bad("radius is a length in metres above 0");
  if (!a.site && !a.center) { viewer.fit(a.fit); if (!a.top && !a.radius) return { ok: true }; }
  else if (a.center) t.set(a.center[0], 0, -a.center[1]); else { if (!site?.children.length) bad("no site plan or survey is imported"); viewer.fitObject(site); }
  const d = a.radius ? a.radius * 2.4 : cam.position.distanceTo(t) || 100;
  const n = northOf(bus.extra.geo).deg * Math.PI / 180;
  if (a.top) cam.position.set(t.x - Math.sin(n) * d * 0.001, t.y + d, t.z + Math.cos(n) * d * 0.001); else if (a.center || a.radius) cam.position.set(t.x + d * 0.55, t.y + d * 0.5, t.z + d * 0.6);
  cam.near = d / 500; cam.far = d * 60; cam.lookAt(t); cam.updateProjectionMatrix(); viewer.controls.update(); viewer.touch?.(); return { ok: true };
}, { kind: "view" });
let logisticsUI;
const ensureLogistics=()=>logisticsUI ||= import("./logistics/browser.js").then(m=>m.installLogisticsUI({bus,viewer,run,downloadBlob})).catch(e=>{logisticsUI=null;throw e;});
bus.register("logistics_preview",async(a,cmd,b)=>{await ensureLogistics();return bus.handlers.get("logistics_preview").run(a,cmd,b);},{kind:"view"});
document.querySelector("#logisticsWorkspace").onclick=()=>ensureLogistics().then(ui=>ui.open()).catch(e=>toast(e.message));
let rendering;
const ensureRendering = () => rendering ||= Promise.all([import("./render/browser.js"), import("./app/render-ui.js")]).then(([engine,uiModule])=>{
  const context={bus,viewer,run,toast,downloadBlob,resolveElement:resolveEl};
  const service=engine.installRenderBrowser(context);
  return uiModule.installRenderUI({...context,service});
}).catch(e=>{rendering=null;throw e;});
for(const name of ["render","render_preview","render_capabilities","render_diagnostics","render_cancel","camera_preview","render_4d"])
  bus.register(name,async(a,cmd,b)=>{await ensureRendering();return bus.handlers.get(name).run(a,cmd,b);},{kind:"view"});
bus.on(ev=>{if(ev.type==="applied"&&bus.extra.render)ensureRendering().catch(e=>toast(e.message));});
document.querySelector("#renderWorkspace").onclick=()=>ensureRendering().then(ui=>ui.open()).catch(e=>toast(e.message));

const NO_VIEW = new Set(["describe", "query", "schedule", "commands", "log", "proposals", "profiles", "save"]);
let drawMs = 0; bus.schedule = (flush) => setTimeout(() => { const t = performance.now(); flush(); drawMs = performance.now() - t; }, document.hidden ? 1000 : Math.min(2000, 16 + drawMs * 4)); // redrawing takes a fifth of the time at most
async function run(name, args = {}, opts = {}) {
  // Redraws are batched while an agent works; a command that reads the view, and anything a person does, sees it up to date.
  if (bus.prepare) try { for (const c of name === "script" ? args.commands || [] : [{ name, args }]) await bus.prepare[c?.name]?.(c.args); } catch { /* the command says what is missing */ }
  const h = bus.handlers.get(name); if (h && h.kind !== "write" && !NO_VIEW.has(name)) bus.flush();
  const r = bus.execute({ name, args, actor: opts.actor || "human", dry_run: opts.dry_run, apply: opts.apply, rev: opts.rev, session: opts.session, id: opts.id });
  if (!opts.actor || opts.actor === "human") bus.flush();
  viewer.touch(); // a command may change what is seen; the view draws only when told or when it finds a change itself
  if (r.ok && r.data && typeof r.data.then === "function") { try { r.data = await r.data; viewer.touch(); } catch (e) { return { ok: false, rev: bus.rev, changed: [], refusals: [{ code: typeof e.code === "string" ? e.code : "bad_arg", message: e.message }] }; } }
  return r;
}
let authoredDirty = true, drawn = null, kernelUp = false; kernelReady.then(() => { kernelUp = true; if (drawn) refreshAuthored(true); });
function refreshAuthored(force = false) {
  const { levels, types, elements } = bus.model.data; const now = [levels, types, ...Object.values(elements)]; // an edited part is a new object
  if (!force && kernelUp && drawn?.length === now.length && now.every((x, i) => x === drawn[i])) return;
  drawn = now;
  const g = buildAuthored(bus.model); const hasAuth = g.children.length > 0;
  viewer.setAuthored(g);
  if (hasAuth) $("#welcome").hidden = true;
  if (hasAuth && authoredDirty && !state.model) { viewer.fit(); authoredDirty = false; }
  if (!state.model) { // the Model panel describes the authored model while there is no opened IFC
    const els = Object.values(bus.model.data.elements); const counts = {}; for (const e of els) { const k = e.ifc_class || e.kind; counts[k] = (counts[k] || 0) + 1; }
    $("#meta").innerHTML = els.length ? `<b>${esc(bus.model.data.name || "Project")}</b> · authored · ${els.length} elements<br>${Object.entries(counts).map(([k, v]) => `${esc(k)} ${v}`).join(" · ")}` : "No model loaded."; }
}
const ui = initSessionUI({ bus, viewer, run, toast, download, onAuthoredChange: () => { refreshAuthored(); fillPlanSelects(); } });
const plan = initPlan({ bus, run, toast, container: $("#view"), onSelect: (id) => (id ? selectAuthored(id, false) : select(null)) });
function fillPlanSelects() {
  const ls = $("#planLevel"), cur = ls.value; ls.innerHTML = bus.model.data.levels.map((l) => `<option value="${esc(l.id)}">${esc(l.name)} (${l.elevation} mm)</option>`).join(""); if (cur) ls.value = cur;
  const wt = $("#planWallType"), cw = wt.value; wt.innerHTML = Object.keys(bus.model.data.types.wall).map((n) => `<option>${esc(n)}</option>`).join(""); if (cw) wt.value = cw;
}
fillPlanSelects();
$("#planLevel").onchange = (e) => plan.setLevel(e.target.value);
const setPlan = (on) => { plan.show(on); $("#viewMode").textContent = on ? "Back to 3D" : "Draw in plan"; $("#tools").hidden = on; if (on) $("#welcome").hidden = true; else refreshAuthored(); };
$("#viewMode").onclick = () => setPlan(!plan.on);
$("#exportIfc").onclick = async () => { const r = await run("export_ifc", {}); if (r.ok) download(`${(bus.model.data.name || "bimja").replace(/[^\w.-]+/g, "_")}.ifc`, r.data, "application/x-step"); };
$("#exportGlb").onclick = async () => { const r = await run("export_gltf", {}); if (r.ok) { const bin = Uint8Array.from(atob(r.data.base64), (c) => c.charCodeAt(0)); downloadBlob("bimja.glb", new Blob([bin], { type: "model/gltf-binary" })); } };
$("#checkAuthored").onclick = async () => { await run("check_handover", {}); document.querySelector('button[data-tab="check"]').click(); };
$("#issues").addEventListener("click", (e) => { const it = e.target.closest("[data-aid]"); if (it) selectAuthored(it.dataset.aid, true); });

const coordUI = installCoordination({ bus, viewer, run, toast, download, downloadBlob,
  getMain: () => (state.model ? { model: state.model, name: state.fileName } : null),
  openIfcBytes: async (bytes) => openModel(await api(), bytes),
  selectIds: (ids, fly = true) => { viewer.highlight(ids, true); if (fly) viewer.fit(ids); } });
addEventListener("bimja:loaded", () => coordUI.renderModels());
const twinUI = installGeoTwin({ bus, viewer, run, toast, download, selectIds: (ids) => { viewer.highlight(ids, false); viewer.fit(ids); },
  resolveElement: (ref) => { if (!ref) return null; if (bus.model.data.elements[ref]) return ref; if (viewer.byId.has(ref)) return ref; return coordUI.guidToViewId(ref) ?? (state.model ? window.bimja.get(ref)?.id : null); } });

// 4D: elements are authored ids or IFC GlobalIds; rules reach the open IFC by class and storey too
const resolveEl = (ref) => { if (!ref) return null; if (bus.model.data.elements[ref]) return ref; if (viewer.byId.has(ref)) return ref; return coordUI.guidToViewId(ref) ?? (state.model ? window.bimja.get(ref)?.id : null); };
{ const hasA = bus.time.has, ruleA = bus.time.resolveRule;
  bus.time.has = (id) => hasA(id) || !!(state.model && window.bimja.get(id)) || coordUI.guidToViewId(id) != null;
  bus.time.resolveRule = (rule) => {
    if (!(rule.ifc_class || rule.storey) || !state.model) return ruleA(rule);
    const cls = rule.ifc_class && [].concat(rule.ifc_class).map((c) => c.toLowerCase());
    return [...state.model.index.elements.values()].filter((e) => !e.isPart && (!cls || cls.includes(String(e.ifcClass).toLowerCase())) && (!rule.storey || e.storey === rule.storey)).map((e) => e.globalId).sort();
  }; }
const timeUI = installTime({ bus, viewer, run, toast, resolveElement: resolveEl, selectIds: (ids, fly) => { viewer.highlight(ids, false); if (fly) viewer.fit(ids); } });

// 5D prices the open IFC (its quantity sets) or, with no IFC open, the authored model
{ const elA = bus.cost.elements, spA = bus.cost.spaceOf, lvA = bus.cost.levels, prA = bus.cost.project;
  bus.cost.elements = () => (state.model ? state.model.index.elements : elA());
  bus.cost.spaceOf = () => (state.model ? rec => rec.spaceRefs || [] : spA());
  bus.cost.levels = () => (state.model ? [...new Set([...state.model.index.elements.values()].map((e) => e.storey).filter(Boolean))].map((name) => ({ name })) : lvA());
  bus.cost.project = () => (state.model ? state.fileName.replace(/\.ifc.*$/i, "") || "IFC model" : prA()); }
installCostUI({ bus, run, toast, download, downloadBlob, resolveElement: resolveEl, selectIds: (ids) => { viewer.highlight(ids, true); viewer.fit(ids); } });

bus.register("walkthrough", (a) => { const on = viewer.walkthrough(a.on !== false, { eyeHeight: +a.eye_height || 1.6, speed: +a.speed || 1.4 }); return { walking: on }; }, { kind: "view" });
viewer.onWalk = (on) => { $("#walkBtn").classList.toggle("on", on); $("#walkBtn").textContent = on ? "Exit walk" : "Walk"; if (on) toast("Walk: WASD or arrows, drag to look, Q/E up/down, Shift to run, Esc to leave"); };
$("#walkBtn").onclick = () => run("walkthrough", { on: !viewer.walk });

installDocsUI({ bus, run, toast, download, downloadBlob });
const siteUI = installSiteUI({ bus, viewer, run, toast, BASE });
$("#clashModel").onclick = async () => { $("#cmSummary").textContent = "Intersecting solids…"; await new Promise((r) => setTimeout(r, 20));
  const r = await run("clash_model", { a: $("#cmA").value, b: $("#cmB").value, min_volume_m3: 0.01 }); if (!r.ok) { $("#cmSummary").textContent = r.refusals[0].message; return; }
  const d = r.data; $("#cmSummary").textContent = `${d.total} clashes over 0.01 m³ · ${d.pairs_tested} pairs tested · ${Object.entries(d.by_discipline_pair).map(([k, v]) => `${k} ${v}`).join(" · ") || "none"}`;
  $("#cmList").innerHTML = d.clashes.slice(0, 60).map((c, i) => `<div class="sheet-row" data-cm="${i}"><span class="grow"><b>${esc(c.a_name)}</b> × <b>${esc(c.b_name)}</b><br><span class="num">${c.a_discipline}/${c.b_discipline} · ${c.volume_m3} m³</span></span></div>`).join("");
  $("#cmList").onclick = (e) => { const row = e.target.closest("[data-cm]"); if (!row) return; const c = d.clashes[+row.dataset.cm]; selectAuthored(c.a, true); }; };
let windUI = null; const loadWind = () => (windUI ||= import("./app/wind-ui.js").then((m) => m.installWindUI({ bus, viewer, toast, download }))).catch((e) => { windUI = null; throw e; }); // the wind tunnel, off the first load
$("#windBtn").onclick = () => loadWind().then((w) => w.toggle()).catch((e) => toast(e.message));
bus.register("wind_tunnel", (a) => loadWind().then((w) => w.command(a)), { kind: "view" });
const simUI = installSimUI({ bus, viewer, run, toast, rebuild: () => refreshAuthored(true), wind: (now) => loadWind().then((w) => w.live(now)).catch((e) => toast(e.message)) }); window.__bimjaSim = simUI;
const teamUI = installTeamUI({ bus, run, toast, sim: simUI }); window.__bimjaTeam = teamUI;
installRevitUI({ bus, run, toast });
installIMUI({ bus, run, toast, download, downloadBlob });
installControlsUI({ bus, run, toast, download, downloadBlob });
installFieldUI({ bus, run, toast, downloadBlob });
installScanUI({ bus, run, toast, viewer });
installSheetUI({ bus, run, viewer });
installPdfUI({ bus, run, viewer });
installOfflineUI({ bus });
import("./app/server-ui.js").then((m) => m.installServerUI({ bus, toast })).catch((e) => console.warn("team server section unavailable:", e.message)); // off the first load
{ // Connect ChatGPT: only when opened with the local companion's private link (plugin/chatgpt/connect.mjs); the link leaves the address bar at once
  const m = /[#&]chatgpt=(ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/[\w-]+)/.exec(location.hash);
  if (m) { history.replaceState(null, "", location.pathname + location.search); import("./app/chatgpt-connect.js").then((x) => x.installChatgptConnect({ link: m[1], toast })).catch((e) => toast(e.message)); }
}
{ // Agent chat loads on first use (click, Ctrl/⌘+J, or the companion connecting), so it costs nothing on first load
  const fab = document.createElement("button"); fab.id = "agentChatBtn"; fab.className = "btn agents"; fab.title = "Chat with the agent (Ctrl/⌘+J)"; fab.textContent = "Agent";
  fab.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:60"; document.body.appendChild(fab);
  let chat = null; const load = (open) => (chat ||= import("./app/agent-chat.js").then((m) => m.installAgentChat({ bus, run, toast, fab }))).then((c) => { if (open) c.toggle(true); }).catch((e) => { chat = null; toast(e.message); });
  const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") { e.preventDefault(); load(true); } };
  const first = () => { removeEventListener("keydown", key); fab.removeEventListener("click", click); window.removeEventListener("bimja-agent-state", onState); };
  const click = () => { first(); load(true); }, onState = () => { if (window.__bimjaAgent?.chat) { first(); load(true); } };
  fab.addEventListener("click", click); addEventListener("keydown", key); window.addEventListener("bimja-agent-state", onState); onState();
}
import("./app/shell-ui.js").then((m) => m.installShellUI({ bus, viewer, run, toast, download, plan })).catch((e) => console.error("BIMja shell UI failed to load", e)); // icons, folding sections, views, storyboard: off the first-load budget
// window.bimja: one function per registered command (same names, args, refusals as MCP), plus run() and helpers
window.bimja = { version: "0.3.0", run: (name, args, opts = {}) => run(name, args, { actor: "agent:console", ...opts }) };
for (const r of REGISTRY) window.bimja[r.name] = (args = {}, opts = {}) => window.bimja.run(r.name, args, opts);
Object.assign(window.bimja, {
  summary,
  elements: (filter = {}) => [...(state.model?.index.elements.values() || [])].filter((e) => Object.entries(filter).every(([k, v]) => e[k] === v)),
  get: (idOrGuid) => [...(state.model?.index.elements.values() || [])].find((e) => e.id === idOrGuid || e.globalId === idOrGuid) || null,
});

const q = new URLSearchParams(location.search).get("model");
if (q) loadUrl(q).catch((err) => ($("#meta").textContent = err.message));
} // viewer initialized

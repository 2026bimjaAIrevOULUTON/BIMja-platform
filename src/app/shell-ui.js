// App shell: tool icons, collapsible panel sections, standard views, keyboard help, the start screen, and the
// storyboard with its full-screen presentation. Everything that changes the project goes through a bus command.
import { SAMPLE_HOUSE, SAMPLE_FRAME } from "./sample-house.js";
import { installLayoutUI } from "./layout-ui.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// One 24-unit stroke icon per tool (drawn with the same stroke as the rail icons).
const ICONS = {
  select: "M5 3l14 8-6 2-2 6z",
  wall: "M3 6h18v12H3zM3 12h18M9 6v6M15 12v6",
  door: "M6 21V3h12v18M4 21h16M14.500 12h.01",
  window: "M4 4h16v16H4zM12 4v16M4 12h16",
  floor: "M3 13l9-5 9 5-9 5zM3 13v3l9 5 9-5v-3",
  room: "M4 4h16v16H4zM4 11h7V4M15 20v-5h5",
  roof: "M3 9h18v5H3zM6 14v6M18 14v6",
  pitched: "M2 13l10-9 10 9M5 11v9h14v-9",
  column: "M8 3h8M8 21h8M10 3v18M14 3v18",
  beam: "M3 9h18v6H3zM7 15v5M17 15v5",
  stair: "M3 20h5v-5h5v-5h5V5h3",
  mass: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  revolve: "M12 3v18M12 5c4 0 6 2 6 5s-2 9-6 9M12 5c-4 0-6 2-6 5s2 9 6 9",
  sweep: "M4 19c5 0 4-13 16-13M4 15v4h4",
  loft: "M8 4h8M5 12h14M9 20h6M8 4l-3 8 4 8M16 4l3 8-4 8",
  boolean: "M9 15A6 6 0 109 3a6 6 0 000 12zM15 21a6 6 0 100-12 6 6 0 000 12z",
  opening: "M5 21V11a7 7 0 0114 0v10M3 21h18",
  moulding: "M4 20V9c4 0 4-5 9-5h7M4 20h16",
  eave: "M4 6h10l6 5M14 6v5c0 3-3 3-3 7",
  jali: "M4 4h16v16H4zM4 12l8-8 8 8-8 8z",
  inlay: "M12 3l2.500 6.500L21 12l-6.500 2.500L12 21l-2.500-6.500L3 12l6.500-2.500z",
  copy: "M8 8h12v12H8zM4 16V4h12",
  rotate: "M20 12a8 8 0 11-3-6.200M20 4v5h-5",
  array: "M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z",
  family: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500",
  place: "M12 21s-6-6-6-11a6 6 0 1112 0c0 5-6 11-6 11zM12 10h.01",
  connect: "M6 15a3 3 0 100-6 3 3 0 000 6zM18 15a3 3 0 100-6 3 3 0 000 6zM9 12h6",
  delete: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
};
for (const k in ICONS) ICONS[k] = ICONS[k].replace(/(\.\d)00/g, "$1");

export function installShellUI({ bus, viewer, run, toast, download, plan, state, select }) {
  installLayoutUI({ bus, viewer, run, toast, state, select });
  // ---------- tool icons ----------
  document.querySelectorAll("[data-ico]").forEach((b) => { const d = ICONS[b.dataset.ico]; if (!d) return; const label = b.textContent.trim();
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg><span>${esc(label)}</span>`; });

  // ---------- collapsible sections: every "h4.sec" folds the controls under it; the choice is remembered ----------
  const KEY = "bimja.ui.folded"; let folded = {}; try { folded = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { /* private mode */ }
  const members = (h) => { const out = []; for (let n = h.nextElementSibling; n && !n.matches("h4.sec, details.adv"); n = n.nextElementSibling) out.push(n); return out; };
  const fold = (h, on) => { h.classList.toggle("folded", on); h.setAttribute("aria-expanded", String(!on)); for (const n of members(h)) n.classList.toggle("sec-folded", on); };
  document.querySelectorAll(".pane h4.sec").forEach((h) => {
    const id = `${h.closest(".pane").dataset.pane}/${h.textContent.trim()}`; h.tabIndex = 0; h.setAttribute("role", "button"); fold(h, !!folded[id]);
    const toggle = () => { const on = !h.classList.contains("folded"); fold(h, on); if (on) folded[id] = 1; else delete folded[id]; try { localStorage.setItem(KEY, JSON.stringify(folded)); } catch { /* private mode */ } };
    h.addEventListener("click", toggle); h.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  });

  // ---------- standard views, edges, keyboard help ----------
  bus.register("view_preset", (a = {}) => {
    const out = {}; if (a.view != null) { if (!viewer.setView(a.view)) throw Object.assign(new Error("view must be top, front, back, left, right or iso, with a model in view"), { code: "bad_arg" }); out.view = a.view; }
    if (a.edges != null) { Object.assign(out, viewer.setEdges(!!a.edges)); $("#edgesBtn").classList.toggle("on", viewer.edgesOn); if (out.skipped) toast("Edges are skipped on very heavy models"); }
    return out;
  }, { kind: "view" });
  $("#viewPresets").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) run("view_preset", { view: b.dataset.view }); });
  $("#edgesBtn").onclick = () => run("view_preset", { edges: !viewer.edgesOn });
  const help = $("#helpDlg"); $("#helpBtn").onclick = () => help.showModal();
  help.addEventListener("click", (e) => { if (e.target === help) help.close(); });
  addEventListener("keydown", (e) => {
    if (/input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    if (e.key === "?") { e.preventDefault(); help.showModal(); }
    else if (e.key === "Tab" && document.body.dataset.ws === "create" && !stage.on) { e.preventDefault(); $("#viewMode").click(); }
    else if ((e.key === "f" || e.key === "F") && !plan.on && !viewer.walk && !stage.on) run("camera", {});
  });

  // ---------- copy / rotate start from the selection ----------
  for (const [btn, extra] of [["#toolCopy", { by: [0, 3000] }], ["#toolRotate", { angle_deg: 90 }]]) $(btn).addEventListener("click", () => {
    const id = window.__bimjaSelectedAuthored; if (id) setTimeout(() => ($("#palArgs").value = JSON.stringify({ ids: [id], ...extra }, null, 2)), 0); else toast("Tip: select an element first and its id is filled in"); });

  // ---------- start screen ----------
  $("#wlNew").onclick = () => { document.querySelector('#subtabs [data-tab="create"]').click(); if (!plan.on) $("#viewMode").click(); toast("Pick Wall, then click points in the plan. Enter finishes the run."); };
  $("#wlHouse").onclick = () => { document.querySelector('#subtabs [data-tab="create"]').click(); $("#demoHouse").click(); };
  $("#wlTeam").onclick = () => document.querySelector('#subtabs [data-tab="brief"]').click();
  $("#demoFrame").onclick = async () => {
    if (!bus.model.elements.some((e) => e.kind === "wall")) { const h = await run("script", { commands: SAMPLE_HOUSE }); if (!h.ok) return toast(h.refusals[0].message); }
    const flat = bus.model.elements.filter((e) => e.kind === "roof").map((e) => e.id);
    const r = await run("script", { commands: [...(flat.length ? [{ name: "delete", args: { ids: flat } }] : []), ...SAMPLE_FRAME] });
    toast(r.ok ? "Added columns, beams, a stair and a gable roof" : r.refusals[0].message);
  };
  $("#scheduleCsv").onclick = async () => { const kind = $("#scheduleKind").value; const r = await run("schedule", { kind }); const rows = r.data || []; if (!rows.length) return toast("Nothing in this schedule yet");
    const cell = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    download(`${kind}-schedule.csv`, [Object.keys(rows[0]).join(","), ...rows.map((x) => Object.values(x).map(cell).join(","))].join("\n"), "text/csv"); };

  // ---------- storyboard ----------
  const sb = $("#storyboard"); const scenes = () => bus.extra.present?.scenes || [];
  const thumb = () => { try { const src = viewer.renderer.domElement; viewer.renderer.render(viewer.scene, viewer.camera); const c = document.createElement("canvas"); c.width = 240; c.height = Math.max(1, Math.round((240 * src.height) / src.width)); c.getContext("2d").drawImage(src, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.6); } catch { return undefined; } };
  bus.present.capture = () => ({ camera: viewer.getPose(), section: +$("#section").value, xray: $("#xray").classList.contains("on"), thumb: thumb() });
  const applyLook = (sc) => { if (+$("#section").value !== sc.section) run("section", { height: sc.section }); if ($("#xray").classList.contains("on") !== !!sc.xray) $("#xray").click(); };
  const goTo = (sc, ms = 900) => { applyLook(sc); return viewer.flyTo(sc.camera, ms); };
  function renderBoard() {
    const list = scenes(); $("#sbHint").textContent = list.length ? `${list.length} scene${list.length > 1 ? "s" : ""}. Click one to go there; edit its title and note in place.` : "Frame a view, then add it as a scene.";
    $("#storyPlay").disabled = !list.length;
    $("#sbList").innerHTML = list.map((x, i) => `<div class="sb-card" data-id="${esc(x.id)}">
      <button class="sb-thumb" data-go title="Go to this scene"${x.thumb ? ` style="background-image:url(${esc(x.thumb)})"` : ""}><i>${i + 1}</i></button>
      <input class="sb-title" data-f="title" value="${esc(x.title)}" maxlength="80" aria-label="Scene title">
      <input class="sb-note" data-f="note" value="${esc(x.note)}" maxlength="400" placeholder="Speaker note" aria-label="Speaker note">
      <div class="sb-acts"><button data-mv="-1" title="Move earlier"${i ? "" : " disabled"}>‹</button><button data-mv="1" title="Move later"${i < list.length - 1 ? "" : " disabled"}>›</button><button data-re title="Replace with the current view">⟳</button><button data-del title="Delete this scene">✕</button></div></div>`).join("")
      || `<p class="note sb-empty">No scenes yet. Orbit to a view you like, set the section or x-ray if you want them, then press “Add scene”.</p>`;
  }
  const showBoard = (on) => { sb.hidden = !on; $("#presentBtn").classList.toggle("on", on); document.body.classList.toggle("storyboard-on", on); if (on) renderBoard(); };
  $("#presentBtn").onclick = () => showBoard(sb.hidden); $("#storyClose").onclick = () => showBoard(false);
  $("#storyAdd").onclick = async () => { if (viewer.box().isEmpty()) return toast("Open or build a model first"); const r = await run("scene", {}); if (!r.ok) toast(r.refusals[0].message); };
  $("#storyPlay").onclick = () => run("present", { on: true });
  $("#sbList").addEventListener("click", async (e) => {
    const card = e.target.closest(".sb-card"); if (!card) return; const id = card.dataset.id; const i = scenes().findIndex((x) => x.id === id);
    if (e.target.closest("[data-go]")) goTo(scenes()[i]);
    else if (e.target.closest("[data-del]")) run("scene", { delete: id });
    else if (e.target.closest("[data-re]")) { await run("scene", { id, recapture: true }); toast("Scene updated to the current view"); }
    else if (e.target.closest("[data-mv]")) run("scene", { move: id, to: i + 1 + +e.target.closest("[data-mv]").dataset.mv });
  });
  $("#sbList").addEventListener("change", (e) => { const f = e.target.dataset.f; const card = e.target.closest(".sb-card"); if (f && card) run("scene", { id: card.dataset.id, [f]: e.target.value }); });
  bus.on((ev) => { if (ev.type === "applied" && !sb.hidden && !document.activeElement?.closest?.("#sbList input")) renderBoard(); else if (ev.type === "applied" && !sb.hidden) setTimeout(renderBoard, 0); });

  // ---------- presentation ----------
  const stage = { on: false, i: 0, timer: null };
  const stageEl = $("#stage");
  function show(i) {
    const list = scenes(); if (!list.length) return; stage.i = (i + list.length) % list.length; const sc = list[stage.i];
    $("#stageCount").textContent = `${stage.i + 1} / ${list.length}`; $("#stageTitleText").textContent = sc.title; $("#stageNote").textContent = sc.note || ""; $("#stageNote").hidden = !sc.note;
    $("#stageDots").innerHTML = list.map((_, k) => `<i class="${k === stage.i ? "on" : ""}"></i>`).join("");
    stageEl.classList.remove("in"); void stageEl.offsetWidth; stageEl.classList.add("in"); goTo(sc, 1600);
  }
  function present(on, { scene, autoplay_s } = {}) {
    clearInterval(stage.timer); stage.timer = null;
    if (!on) { if (!stage.on) return { presenting: false }; stage.on = false; stageEl.hidden = true; viewer.grid.visible = stage.grid; document.body.classList.remove("presenting"); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); viewer.resize(); return { presenting: false }; }
    const list = scenes(); if (!list.length) throw Object.assign(new Error("no scenes yet: save some views with scene first"), { code: "bad_arg" });
    if (plan.on) $("#viewMode").click(); if (viewer.walk) viewer.walkthrough(false);
    let i = 0; if (scene != null) { i = typeof scene === "number" ? scene - 1 : list.findIndex((x) => x.id === scene); if (!list[i]) throw Object.assign(new Error(`no scene ${scene}`), { code: "no_such_element" }); }
    stage.grid = viewer.grid.visible; viewer.grid.visible = false; stage.on = true; stageEl.hidden = false; document.body.classList.add("presenting"); document.documentElement.requestFullscreen?.().catch(() => {}); setTimeout(() => viewer.resize(), 50); show(i);
    const s = Number(autoplay_s); if (s >= 2) stage.timer = setInterval(() => show(stage.i + 1), s * 1000);
    return { presenting: true, scene: list[i].id, scenes: list.length };
  }
  bus.register("present", (a = {}) => present(a.on !== false, a), { kind: "view" });
  $("#stagePrev").onclick = () => show(stage.i - 1); $("#stageNext").onclick = () => show(stage.i + 1); $("#stageExit").onclick = () => present(false);
  addEventListener("keydown", (e) => { if (!stage.on) return;
    if (e.key === "Escape") { e.preventDefault(); present(false); } else if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") { e.preventDefault(); show(stage.i + 1); } else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); show(stage.i - 1); } }, true);
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && stage.on) present(false); });
  return { showBoard, present, renderBoard };
}

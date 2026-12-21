// Session UI: command palette, Create tools, schedules, log with proposals, agent ghost cursors, keyboard,
// project save/open and the attached-agent bridge. Every control emits a bus command; nothing mutates state directly.
import { REGISTRY, byName } from "../commands/registry.js";
import { SAMPLE_HOUSE } from "./sample-house.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function initSessionUI({ bus, viewer, run, toast, download, onAuthoredChange }) {
  // ---------- palette ----------
  const dlg = $("#palette"); let current = null, active = 0;
  const list = () => REGISTRY.filter((r) => r.status === "live" || r.status === "stub");
  function openPalette(name) {
    $("#paletteSearch").value = ""; renderList(""); $("#paletteEdit").hidden = true; $("#paletteList").hidden = false;
    if (!dlg.open) dlg.showModal();
    if (name) pick(name); else $("#paletteSearch").focus();
  }
  function renderList(q) {
    const f = q.toLowerCase(); const items = list().filter((r) => !f || r.name.includes(f) || r.help.toLowerCase().includes(f) || r.domain.includes(f));
    active = Math.min(active, Math.max(0, items.length - 1));
    $("#paletteList").innerHTML = items.map((r, i) => `<div class="pal-item${i === active ? " on" : ""}" data-name="${r.name}"><span><b>${r.name}</b> <small>${esc(r.help)}</small></span><span class="st">${r.domain}${r.status === "stub" ? " · soon" : ""}</span></div>`).join("");
  }
  function pick(name) {
    current = byName[name]; $("#paletteList").hidden = true; $("#paletteEdit").hidden = false;
    $("#palName").textContent = name; $("#palHelp").textContent = current.help;
    $("#palArgs").value = JSON.stringify(current.example || {}, null, 2); $("#palOut").textContent = ""; $("#palArgs").focus();
  }
  $("#paletteSearch").addEventListener("input", (e) => { active = 0; renderList(e.target.value); });
  $("#paletteSearch").addEventListener("keydown", (e) => {
    const items = [...document.querySelectorAll(".pal-item")];
    if (e.key === "ArrowDown") { active = Math.min(active + 1, items.length - 1); renderList(e.target.value); e.preventDefault(); }
    if (e.key === "ArrowUp") { active = Math.max(active - 1, 0); renderList(e.target.value); e.preventDefault(); }
    if (e.key === "Enter") { e.preventDefault(); if (items[active]) pick(items[active].dataset.name); }
  });
  $("#paletteList").addEventListener("click", (e) => { const it = e.target.closest(".pal-item"); if (it) pick(it.dataset.name); });
  $("#paletteForm").addEventListener("submit", async (e) => {
    const how = e.submitter?.value; if (how === "cancel") return; e.preventDefault();
    let args; try { args = JSON.parse($("#palArgs").value || "{}"); } catch (err) { $("#palOut").textContent = `Arguments are not valid JSON: ${err.message}`; return; }
    const r = await run(current.name, args, { dry_run: how === "dry" });
    $("#palOut").textContent = JSON.stringify(r.ok ? { ok: true, rev: r.rev, changed: r.changed, dry_run: r.dry_run, data: summarise(r.data) } : r, null, 2);
    if (r.ok && how === "run" && current.kind !== "read") setTimeout(() => dlg.close(), 350);
  });
  const summarise = (d) => (typeof d === "string" && d.length > 300 ? `${d.slice(0, 80)}… (${d.length} chars)` : d);
  $("#paletteBtn").onclick = () => openPalette();
  document.querySelectorAll("[data-cmd]").forEach((b) => (b.onclick = () => openPalette(b.dataset.cmd)));

  // ---------- session controls ----------
  $("#undo").onclick = () => run("undo", {});
  $("#redo").onclick = () => run("redo", {});
  $("#pauseAgents").onclick = () => run("pause_agents", {});
  $("#saveProject").onclick = async () => { const r = await run("save", {}); if (r.ok) download("project.bimja.json", JSON.stringify(r.data, null, 1), "application/json"); };
  $("#projectFile").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; e.target.value = "";
    try { await window.__bimjaKernel; const r = await run("load_project", { project: JSON.parse(await f.text()) }); toast(r.ok ? `Opened ${f.name}` : r.refusals[0].message); } catch (err) { toast(`Not a project file: ${err.message}`); }
  };
  $("#deleteSel").onclick = () => { const id = window.__bimjaSelectedAuthored; if (id) run("delete", { ids: [id] }); else toast("Select an authored element first"); };
  $("#demoHouse").onclick = () => run("script", { commands: SAMPLE_HOUSE });

  // ---------- schedules ----------
  const renderSchedule = async () => {
    const r = await run("schedule", { kind: $("#scheduleKind").value }, { quiet: true }); const all = r.data || [], rows = all.slice(0, 500);
    $("#schedule").innerHTML = rows.length ? `${all.length > rows.length ? `<p class="note">First ${rows.length} of ${all.length}. The CSV has them all.</p>` : ""}<table><tr>${Object.keys(rows[0]).map((k) => `<th>${esc(k)}</th>`).join("")}</tr>${rows.map((row) => `<tr>${Object.values(row).map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</table>` : `<p class="note">Nothing yet.</p>`;
  };
  $("#scheduleKind").onchange = renderSchedule;

  // ---------- log & proposals ----------
  const argText = new WeakMap(); const argsOf = (e) => { let t = argText.get(e); if (t == null) argText.set(e, (t = JSON.stringify(e.args).slice(0, 200))); return t; }; // a big import is read once, not on every redraw
  const renderLog = () => {
    const props = [...bus.proposals.values()];
    $("#propCount").hidden = !props.length; $("#propCount").textContent = props.length;
    $("#proposals").innerHTML = (props.length > 1 ? `<div class="row"><button class="btn primary" data-applyall>Apply all ${props.length}</button></div>` : "") + props.map((p) => `<div class="prop"><div class="prop-head"><span class="who">${esc(p.cmd.actor)}</span> wants to run <b>${esc(p.cmd.name)}</b></div>
      <code class="args">${esc(JSON.stringify(p.cmd.args).slice(0, 220))}</code>
      <div class="note">${p.diff.added.length + p.diff.modified.length + p.diff.removed.length ? `Adds ${p.diff.added.length} · changes ${p.diff.modified.length} · removes ${p.diff.removed.length} elements` : "No element changes (schedule, cost or settings data)"}. Nothing changes until you apply.</div>
      <div class="row"><button class="btn primary" data-apply="${p.id}">Apply</button><button class="btn" data-reject="${p.id}">Reject</button></div></div>`).join("");
    const who = $("#logAgent")?.value || ""; const team = bus.extra.team?.members || [];
    if ($("#logAgent") && $("#logAgent").dataset.n !== String(team.length)) { $("#logAgent").dataset.n = team.length; $("#logAgent").innerHTML = `<option value="">Everyone</option><option value="human">People</option>${team.map((m) => `<option value="${esc(m.actor)}">${esc(m.title)}</option>`).join("")}`; $("#logAgent").value = who; }
    const label = (a) => { const m = member(a); return m ? `<span class="who-chip" style="--who:${esc(m.colour)}">${esc(m.title)}</span>` : esc(a); };
    $("#log").innerHTML = bus.log.filter((e) => !who || e.actor === who).slice(-200).reverse().map((e) => `<div class="logrow ${e.actor.startsWith("agent") ? "agent" : "human"}"><b>${esc(e.name)}</b> · ${label(e.actor)}${e.approvedBy ? ` (applied by ${esc(e.approvedBy)})` : ""} <small>rev ${e.rev} · ${e.changed.length} changed</small><br><small>${esc(argsOf(e))}</small></div>`).join("") || `<p class="note">No changes yet.</p>`;
    $("#rev").textContent = `rev ${bus.rev}`;
    $("#pauseAgents").textContent = bus.paused ? "Agents: paused" : "Agents: on"; $("#pauseAgents").classList.toggle("on", bus.paused);
  };
  $("#proposals").addEventListener("click", (e) => {
    const a = e.target.closest("[data-apply]"), r = e.target.closest("[data-reject]");
    if (e.target.closest("[data-applyall]")) (async () => { let left = 0, why = ""; for (const id of [...bus.proposals.keys()]) { const x = await run("apply_proposal", { id }); if (!x.ok) { left++; why = x.refusals[0].message; } } toast(left ? `${left} could not be applied. ${why}` : "All changes applied"); })();
    if (a) run("apply_proposal", { id: a.dataset.apply }); if (r) run("reject_proposal", { id: r.dataset.reject });
  });
  $("#logAgent").onchange = () => renderLog();
  $("#exportLog").onclick = () => download("bimja-log.json", JSON.stringify(bus.log, null, 1), "application/json");

  // ---------- agent ghost cursors (one per team member, in its colour) ----------
  const ghosts = new Map(); const member = (actor) => bus.extra.team?.members?.find((m) => m.actor === actor);
  function ghost(actor, ids) {
    const id = ids.find((x) => viewer.byId.has(x)); if (!id) return; const p = viewer.screenPos(id); if (!p) return;
    let el = ghosts.get(actor); if (!el) { el = document.createElement("div"); el.className = "ghost-cursor"; $("#ghosts").appendChild(el); ghosts.set(actor, el); }
    const m = member(actor); el.textContent = m ? m.title : actor.replace(/^agent:/, ""); el.style.setProperty("--who", m?.colour || ""); el.classList.toggle("team", !!m);
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.style.opacity = 1;
    clearTimeout(el._t); el._t = setTimeout(() => (el.style.opacity = 0), 4000);
  }

  bus.on((ev) => {
    if (ev.type === "proposal") { toast(`${ev.cmd.actor} proposed ${ev.cmd.name}. Review it in Activity.`); }
    if (ev.type === "refused" && ev.cmd?.actor === "human") toast(ev.result.refusals[0].message);
    if (ev.type !== "applied") renderLog();
  });
  $("#wlClose").onclick = () => ($("#welcome").hidden = true);
  bus.onSettled((evs) => { $("#welcome").hidden = true; onAuthoredChange(); renderSchedule(); renderLog(); const e = evs.findLast((x) => x.entry.actor?.startsWith("agent"))?.entry; if (e) setTimeout(() => ghost(e.actor, e.changed), 50); });
  renderLog(); renderSchedule();

  // ---------- keyboard: every pointer action has a key ----------
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open]")) $("#welcome").hidden = true;
    const typing = /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); run("undo", {}); }
    else if (mod && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); run("redo", {}); }
    else if (e.key === "p" || e.key === "P") run("pause_agents", {});
    else if ((e.key === "Delete" || e.key === "Backspace") && window.__bimjaSelectedAuthored) run("delete", { ids: [window.__bimjaSelectedAuthored] });
  });

  // ---------- agent link (agent-link.js) and the copy kept across a reload (recover.js), both after the first paint ----------
  const m = location.hash.match(/bimja=(ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/[\w-]+)(~pair)?/);
  if (m) history.replaceState(null, "", location.pathname + location.search); // the key leaves the address bar at once
  import("./recover.js").then((r) => r.installRecover({ bus, toast })).catch((e) => console.warn("recovery copy unavailable:", e.message))
    .then(() => import("./agent-link.js")).then((a) => a.installAgentLink({ bus, toast, run: (n, args, o) => window.bimja.run(n, args, o), link: m && { url: m[1], pair: !!m[2] } })).catch((e) => console.warn("agent link unavailable:", e.message));
  return { openPalette, renderLog };
}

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
    const r = await run("schedule", { kind: $("#scheduleKind").value }, { quiet: true }); const rows = r.data || [];
    $("#schedule").innerHTML = rows.length ? `<table><tr>${Object.keys(rows[0]).map((k) => `<th>${esc(k)}</th>`).join("")}</tr>${rows.map((row) => `<tr>${Object.values(row).map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</table>` : `<p class="note">Nothing yet.</p>`;
  };
  $("#scheduleKind").onchange = renderSchedule;

  // ---------- log & proposals ----------
  const renderLog = () => {
    const props = [...bus.proposals.values()];
    $("#propCount").hidden = !props.length; $("#propCount").textContent = props.length;
    $("#proposals").innerHTML = props.map((p) => `<div class="prop"><div class="prop-head"><span class="who">${esc(p.cmd.actor)}</span> wants to run <b>${esc(p.cmd.name)}</b></div>
      <code class="args">${esc(JSON.stringify(p.cmd.args).slice(0, 220))}</code>
      <div class="note">${p.diff.added.length + p.diff.modified.length + p.diff.removed.length ? `Adds ${p.diff.added.length} · changes ${p.diff.modified.length} · removes ${p.diff.removed.length} elements` : "No element changes (schedule, cost or settings data)"}. Nothing changes until you apply.</div>
      <div class="row"><button class="btn primary" data-apply="${p.id}">Apply</button><button class="btn" data-reject="${p.id}">Reject</button></div></div>`).join("");
    const who = $("#logAgent")?.value || ""; const team = bus.extra.team?.members || [];
    if ($("#logAgent") && $("#logAgent").dataset.n !== String(team.length)) { $("#logAgent").dataset.n = team.length; $("#logAgent").innerHTML = `<option value="">Everyone</option><option value="human">People</option>${team.map((m) => `<option value="${esc(m.actor)}">${esc(m.title)}</option>`).join("")}`; $("#logAgent").value = who; }
    const label = (a) => { const m = member(a); return m ? `<span class="who-chip" style="--who:${esc(m.colour)}">${esc(m.title)}</span>` : esc(a); };
    $("#log").innerHTML = bus.log.filter((e) => !who || e.actor === who).slice(-200).reverse().map((e) => `<div class="logrow ${e.actor.startsWith("agent") ? "agent" : "human"}"><b>${esc(e.name)}</b> · ${label(e.actor)}${e.approvedBy ? ` (applied by ${esc(e.approvedBy)})` : ""} <small>rev ${e.rev} · ${e.changed.length} changed</small><br><small>${esc(JSON.stringify(e.args).slice(0, 200))}</small></div>`).join("") || `<p class="note">No changes yet.</p>`;
    $("#rev").textContent = `rev ${bus.rev}`;
    $("#pauseAgents").textContent = bus.paused ? "Agents: paused" : "Agents: on"; $("#pauseAgents").classList.toggle("on", bus.paused);
  };
  $("#proposals").addEventListener("click", (e) => {
    const a = e.target.closest("[data-apply]"), r = e.target.closest("[data-reject]");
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
    if (ev.type === "applied") { onAuthoredChange(); renderSchedule(); if (ev.entry.actor.startsWith("agent")) setTimeout(() => ghost(ev.entry.actor, ev.entry.changed), 50); }
    if (ev.type === "proposal") { toast(`${ev.cmd.actor} proposed ${ev.cmd.name}. Review it in Activity.`); }
    if (ev.type === "refused" && ev.cmd?.actor === "human") toast(ev.result.refusals[0].message);
    renderLog();
  });
  renderLog(); renderSchedule();

  // ---------- keyboard: every pointer action has a key ----------
  addEventListener("keydown", (e) => {
    const typing = /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); run("undo", {}); }
    else if (mod && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); run("redo", {}); }
    else if (e.key === "p" || e.key === "P") run("pause_agents", {});
    else if ((e.key === "Delete" || e.key === "Backspace") && window.__bimjaSelectedAuthored) run("delete", { ids: [window.__bimjaSelectedAuthored] });
  });

  // ---------- attached agent bridge (ws://127.0.0.1, token in the URL fragment) ----------
  connectAgent({ bus, toast });
  return { openPalette, renderLog };
}

// The link's token is kept for this tab only (sessionStorage), so a reload reconnects. Messages the bridge does not
// know (the in-app chat's) are passed on as "bimja-agent-msg"; the chat sends through window.__bimjaAgent.send.
function connectAgent({ bus, toast }) {
  const KEY = "bimja.agent.ws"; const pat = /^ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/[\w-]+$/;
  const m = location.hash.match(/bimja=(ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/[\w-]+)/);
  let url = m?.[1] || null;
  if (m) { history.replaceState(null, "", location.pathname + location.search); try { sessionStorage.setItem(KEY, url); } catch { /* private mode */ } } // drop the token from the address bar
  else { try { const s = sessionStorage.getItem(KEY); if (s && pat.test(s)) url = s; } catch { /* private mode */ } }
  const state = (window.__bimjaAgent = { connected: false, chat: null, send: () => false });
  const tell = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));
  if (!url) return;
  let actor = "agent:mcp", tries = 0, everOpen = false; const bar = document.createElement("div"); bar.id = "agentBar"; bar.textContent = "Connecting agent…"; document.querySelector("#view").appendChild(bar);
  const open = () => {
    let ws;
    try { ws = new WebSocket(url); } catch (e) { bar.textContent = `Agent connection blocked: ${e.message}`; return; }
    state.send = (o) => { if (ws.readyState !== 1) return false; ws.send(JSON.stringify(o)); return true; };
    ws.onopen = () => { tries = 0; everOpen = true; bar.textContent = "Agent connected"; };
    ws.onerror = () => (bar.textContent = "Agent connection failed (is bimja-mcp or bimja-agent running? Allow local network access if the browser asks)");
    ws.onclose = (ev) => {
      state.connected = false; tell("bimja-agent-state", state); bar.textContent = "Agent disconnected";
      if (ev.code === 4000) return; // another tab took over
      if (everOpen && tries < 20) setTimeout(open, Math.min(1000 * 2 ** tries++, 8000)); // the companion restarted or the network blinked
      else if (!everOpen) { try { sessionStorage.removeItem(KEY); } catch { /* private mode */ } }
    };
    ws.onmessage = async (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === "hello") { actor = String(msg.actor || "agent:mcp").slice(0, 48); bar.textContent = `🤖 ${actor.replace("agent:", "")} connected`; bar.hidden = !!msg.chat; if (!msg.chat) toast(`${actor} connected`); state.connected = true; state.chat = msg.chat || null; tell("bimja-agent-state", state); return; }
      if (msg.type === "execute") {
        const c = msg.cmd || {}; // actor is assigned by the server; the page never trusts an actor from elsewhere
        let result = await window.bimja.run(c.name, c.args || {}, { actor, dry_run: c.dry_run, apply: c.apply, rev: c.rev, session: c.session, id: c.id });
        ws.send(JSON.stringify({ id: msg.id, result }));
        return;
      }
      tell("bimja-agent-msg", msg);
    };
  };
  open();
}

// Agent chat: talk to a coding agent inside BIMja and watch it work on the open model.
// The agent is the command line agent on the person's own computer (Claude Code or Codex, signed in to their own plan),
// reached through the local BIMja Agent companion (mcp/bimja-agent.mjs). No API key and no credential ever reaches this
// page: it only sends the person's message to 127.0.0.1 and runs the commands that come back through the same bus as
// every other change (attributed to agent:chat, proposals by default, undoable).
import "./agent-chat.css";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** Small, safe formatting for agent text: escaped first, then code, bold, bullets and line breaks. */
export function renderText(s) {
  const blocks = String(s ?? "").split(/```/); let out = "";
  blocks.forEach((b, i) => {
    if (i % 2) { out += `<pre>${esc(b.replace(/^[a-z]*\n/, ""))}</pre>`; return; }
    let h = esc(b).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
    h = h.split("\n").map((l) => { const m = l.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/); return m ? `<div class="ac-li">${m[1]}</div>` : l.match(/^#{1,4}\s+/) ? `<b>${l.replace(/^#{1,4}\s+/, "")}</b><br>` : `${l}<br>`; }).join("");
    out += h.replace(/(<br>)+$/, "").replace(/<\/div><br>/g, "</div>");
  });
  return out;
}
const LS = "bimja.agentchat.v1", MAX_KEEP = 120;
const icon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01"/></svg>`;

export function installAgentChat({ bus, run, toast, fab = document.createElement("button") }) {
  const st = { open: false, items: [], busy: false, live: null, status: null, connected: false, decided: {} };
  try { st.items = (JSON.parse(localStorage.getItem(LS) || "[]") || []).slice(-MAX_KEEP); } catch { /* fresh */ }
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify(st.items.filter((i) => i.kind !== "live").slice(-MAX_KEEP))); } catch { /* full or private */ } };
  const agent = () => window.__bimjaAgent || { connected: false, send: () => false };
  const send = (o) => agent().send(o);
  const projectName = () => bus.model?.data?.name || bus.extra?.brief?.name || "default";

  // ---------- DOM ----------
  fab.id = "agentChatBtn"; fab.className = "btn agents"; fab.title = "Chat with the agent (Ctrl/⌘+J)"; fab.innerHTML = `${icon}<span>Agent</span>`;
  const panel = document.createElement("aside"); panel.id = "agentChat"; panel.hidden = true; panel.setAttribute("aria-label", "Agent chat");
  panel.innerHTML = `
    <header class="ac-head">
      <b>${icon} Agent</b><span class="ac-dot" id="acDot" title="Not connected"></span><span class="grow"></span>
      <button class="btn mini" id="acNew" title="Start a new conversation (remembered notes stay)">New chat</button>
      <button class="btn icon" id="acClose" aria-label="Close chat">✕</button>
    </header>
    <div class="ac-bar" id="acBar" hidden>
      <label>Agent <select id="acProvider"></select></label>
      <label>Changes <select id="acMode"><option value="ask">Ask me first</option><option value="apply">Apply directly</option></select></label>
      <button class="btn mini" id="acMem" title="What the agent remembers for this project">Memory <span id="acMemN">0</span></button>
    </div>
    <div class="ac-mem" id="acMemBox" hidden></div>
    <div class="ac-list" id="acList" role="log" aria-live="polite"></div>
    <form class="ac-compose" id="acForm">
      <textarea id="acInput" rows="2" placeholder="Ask the agent to model, check, schedule, price or document…" aria-label="Message to the agent"></textarea>
      <button class="btn primary" id="acSend" type="submit">Send</button>
    </form>`;
  document.body.append(fab, panel);
  const $ = (s) => panel.querySelector(s);
  const list = $("#acList");

  const setupCard = () => `<div class="ac-card">
    <b>Connect the agent on your computer</b>
    <p>The agent runs through the coding agent you already use, signed in to your own plan. BIMja needs no API key and never sees your sign-in.</p>
    <ol>
      <li>Install <b>Claude Code</b> or <b>Codex</b> and sign in to it once (<code>claude auth login</code> or <code>codex login</code>).</li>
      <li>In a copy of the BIMja repository run <code>npm run agent</code>. It opens BIMja with a private link.</li>
      <li>This panel turns green and you can start typing.</li>
    </ol>
    <p class="note">The link works only on this computer. Details: docs/AGENT-CHAT.md.</p></div>`;

  const toolLine = (t) => {
    const r = t.result, name = t.name === "bimja_run" ? (t.args?.name || "command") : t.name.replace(/^bimja_/, "").replace(/_/g, " ");
    let state = "…", cls = "run";
    if (t.done) {
      if (!t.ok) { cls = "bad"; state = r?.refusals?.[0]?.message || t.text || "refused"; }
      else if (r?.proposal) { const d = st.decided[r.proposal]; cls = d === "applied" ? "ok" : d ? "bad" : "wait"; state = d === "applied" ? "applied by you" : d === "rejected" ? "rejected by you" : bus.proposals.has(r.proposal) ? "waiting for you" : "proposal no longer open"; }
      else if (t.args?.dry_run) { cls = "ok"; state = "checked, nothing changed"; }
      else { cls = "ok"; state = r?.changed?.length ? `${r.changed.length} changed · rev ${r.rev}` : "done"; }
    }
    const prop = t.done && r?.proposal && bus.proposals.has(r.proposal);
    const d = r?.diff; const diff = d ? `adds ${d.added?.length || 0} · changes ${d.modified?.length || 0} · removes ${d.removed?.length || 0}` : "";
    return `<details class="ac-tool ${cls}"><summary><span class="ac-tn">${esc(name)}</span><span class="ac-ts">${esc(String(state).slice(0, 90))}</span></summary>
      <code>${esc(JSON.stringify(t.name === "bimja_run" ? t.args?.args || {} : t.args || {}).slice(0, 600))}</code>${t.done && t.text ? `<code class="res">${esc(String(t.text).slice(0, 700))}</code>` : ""}</details>
      ${prop ? `<div class="ac-prop"><span>${esc(diff || "A change")} is waiting.</span><button class="btn primary mini" data-apply="${esc(r.proposal)}">Apply</button><button class="btn mini" data-reject="${esc(r.proposal)}">Reject</button></div>` : ""}`;
  };
  const itemHtml = (it) => {
    if (it.kind === "user") return `<div class="ac-msg user">${esc(it.text).replace(/\n/g, "<br>")}</div>`;
    if (it.kind === "note") return `<div class="ac-note ${it.bad ? "bad" : ""}">${renderText(it.text)}${it.login ? `<div class="row"><button class="btn mini" data-login="${esc(it.login)}">Sign in</button></div>` : ""}${it.setup ? `<div class="row"><button class="btn mini" data-refresh>Check again</button></div>` : ""}</div>`;
    return `<div class="ac-msg agent">${it.parts.map((p) => (p.t === "text" ? `<div class="ac-text">${renderText(p.text)}</div>` : toolLine(p))).join("")}${it.kind === "live" ? `<div class="ac-typing"><i></i><i></i><i></i></div>` : ""}</div>`;
  };
  let raf = 0;
  const render = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0;
    const near = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.innerHTML = (st.connected ? "" : setupCard()) + (st.items.length || !st.connected ? "" : `<div class="ac-empty"><b>What should we do?</b><div class="ac-sugs">${["Describe this model and what is missing", "Draw a 9 m by 6 m house with a door and two windows", "Run a clash check and list the worst five", "Make a GA plan sheet for the ground floor"].map((s) => `<button class="btn" data-sug="${esc(s)}">${esc(s)}</button>`).join("")}</div></div>`) + st.items.map(itemHtml).join("");
    if (near) list.scrollTop = list.scrollHeight;
    $("#acSend").textContent = st.busy ? "Stop" : "Send"; $("#acSend").classList.toggle("primary", !st.busy);
    $("#acInput").disabled = !st.connected; $("#acBar").hidden = !st.connected;
    $("#acDot").className = `ac-dot ${st.connected ? (st.busy ? "busy" : "on") : ""}`; $("#acDot").title = st.connected ? (st.busy ? "Working" : "Connected") : "Not connected";
    fab.classList.toggle("busy", st.busy); fab.classList.toggle("on", st.connected);
  }); };
  const note = (text, extra = {}) => { st.items.push({ kind: "note", text, ...extra }); keep(); render(); };

  function applyStatus(s) {
    if (!s) return; st.status = s;
    if (typeof s.busy === "boolean" && s.busy !== st.busy) { st.busy = s.busy; if (s.busy) live(); else endLive(); } // a turn that outlived a reload stays stoppable
    $("#acProvider").innerHTML = s.providers.map((p) => `<option value="${p.id}" ${p.id === s.provider ? "selected" : ""}>${esc(p.label)}${p.installed ? "" : " (not installed)"}</option>`).join("");
    $("#acMode").value = s.mode; $("#acMemN").textContent = s.memory?.length || 0;
    $("#acMemBox").innerHTML = (s.memory?.length ? s.memory.map((n) => `<div class="ac-memrow"><span>${esc(n.text)}</span><button class="btn mini" data-forget="${esc(n.text)}" title="Forget this note">✕</button></div>`).join("") : `<p class="note">Nothing remembered yet. Tell the agent a preference ("always use 3.2 m storeys") and it keeps it for this project on this computer.</p>`);
  }
  const syncState = () => {
    const a = agent(); const was = st.connected; st.connected = !!(a.connected && a.chat);
    if (st.connected) { applyStatus(a.chat); send({ type: "chat.status", project: projectName() }); }
    if (was && !st.connected && st.busy) { endLive(); st.busy = false; note("The connection to the agent on your computer dropped. It reconnects by itself when the companion is running.", { bad: true }); }
    render();
  };

  // ---------- a turn ----------
  const live = () => { if (!st.live) { st.live = { kind: "live", parts: [] }; st.items.push(st.live); } return st.live; };
  const endLive = () => { if (st.live) { st.live.kind = "agent"; if (!st.live.parts.length) st.items.splice(st.items.indexOf(st.live), 1); st.live = null; } keep(); };
  function onEvent(ev) {
    if (ev.type === "start") { st.busy = true; live(); }
    else if (ev.type === "delta") { const l = live(), last = l.parts.at(-1); if (last?.t === "text" && last.open) last.text += ev.text; else l.parts.push({ t: "text", text: ev.text, open: true }); }
    else if (ev.type === "text") { const l = live(), last = l.parts.at(-1); if (ev.streamed && last?.t === "text" && last.open) { last.text = ev.text; last.open = false; } else l.parts.push({ t: "text", text: ev.text }); }
    else if (ev.type === "tool") { const l = live(); const last = l.parts.at(-1); if (last?.t === "text") last.open = false; l.parts.push({ t: "tool", id: ev.id, name: ev.name, args: ev.args }); }
    else if (ev.type === "tool_result") { const t = live().parts.find((p) => p.t === "tool" && p.id === ev.id); if (t) Object.assign(t, { done: true, ok: ev.ok, text: ev.text, result: ev.result ? { ok: ev.result.ok, rev: ev.result.rev, changed: ev.result.changed, proposal: ev.result.proposal, diff: ev.result.diff, refusals: ev.result.refusals } : null }); if (/memory/.test(t?.name || "")) send({ type: "chat.status" }); }
    else if (ev.type === "note") note(ev.text);
    else if (ev.type === "done") {
      if (!ev.ok && st.live?.parts.at(-1)?.t === "text" && st.live.parts.at(-1).text.trim() === String(ev.error || "").trim()) st.live.parts.pop(); // the program printed its error as a reply too
      endLive(); st.busy = false;
      if (!ev.ok && !ev.stopped) note(ev.login ? `${ev.error}\n\nSign in to your plan in the agent's own sign-in window, then send the message again.` : ev.error || "The agent stopped.", { bad: true, login: ev.login ? st.status?.provider : undefined, setup: !!ev.setup });
      if (ev.stopped) note("Stopped.");
    }
    render();
  }
  function submit(text) {
    text = String(text || "").trim(); if (!text) return;
    if (!st.connected) { toast("Connect the agent first: run npm run agent on this computer"); return; }
    if (st.busy) return;
    st.items.push({ kind: "user", text }); keep(); st.busy = true; live(); render();
    const context = { rev: bus.rev, selected: window.__bimjaSelectedAuthored || window.__bimjaSelectedIfc || null, proposals_waiting: bus.proposals.size, elements: Object.keys(bus.model?.data?.elements || {}).length };
    if (!send({ type: "chat.send", text, project: projectName(), context })) onEvent({ type: "done", ok: false, error: "The agent on your computer is not reachable." });
  }

  // ---------- events ----------
  const toggle = (on = !st.open) => { st.open = on; panel.hidden = !on; fab.classList.toggle("open", on); document.body.classList.toggle("agent-chat-open", on); if (on) { render(); setTimeout(() => { list.scrollTop = list.scrollHeight; $("#acInput").focus(); }, 30); } };
  fab.onclick = () => toggle(); $("#acClose").onclick = () => toggle(false);
  $("#acForm").addEventListener("submit", (e) => { e.preventDefault(); if (st.busy) return send({ type: "chat.stop" }); const i = $("#acInput"); submit(i.value); i.value = ""; });
  $("#acInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#acForm").requestSubmit(); } });
  $("#acNew").onclick = () => { if (st.busy) send({ type: "chat.stop" }); send({ type: "chat.new" }); st.items = []; st.live = null; st.busy = false; keep(); render(); };
  $("#acProvider").onchange = (e) => send({ type: "chat.set", provider: e.target.value });
  $("#acMode").onchange = (e) => send({ type: "chat.set", mode: e.target.value });
  $("#acMem").onclick = () => ($("#acMemBox").hidden = !$("#acMemBox").hidden);
  panel.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.sug) submit(b.dataset.sug);
    if (b.dataset.apply) { const r = await run("apply_proposal", { id: b.dataset.apply }); if (!r.ok) toast(r.refusals?.[0]?.message || "Could not apply"); else st.decided[b.dataset.apply] = "applied"; render(); }
    if (b.dataset.reject) { await run("reject_proposal", { id: b.dataset.reject }); st.decided[b.dataset.reject] = "rejected"; render(); }
    if (b.dataset.login) send({ type: "chat.login", provider: b.dataset.login });
    if (b.hasAttribute("data-refresh")) send({ type: "chat.status", refresh: true, project: projectName() });
    if (b.dataset.forget) send({ type: "chat.forget", match: b.dataset.forget });
  });
  addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") { e.preventDefault(); toggle(); } });
  window.addEventListener("bimja-agent-state", syncState);
  window.addEventListener("bimja-agent-msg", (e) => { const m = e.detail || {}; if (m.type === "chat") onEvent(m.ev || {}); else if (m.type === "chat.status") { applyStatus(m.status); render(); } });
  bus.on((ev) => { if (st.open && (ev.type === "applied" || ev.type === "proposal_rejected" || ev.type === "proposal")) render(); });
  syncState();
  if (agent().connected && agent().chat) toggle(true);
  else window.addEventListener("bimja-agent-state", function first() { if (agent().connected && agent().chat) { window.removeEventListener("bimja-agent-state", first); toggle(true); } });
  return { toggle, submit, state: st };
}

// Shared projects on a BIMja team server (server/). Same-origin only: the section shows when the app is served by the
// server. While a shared project is open, every change made here (by the person or an approved agent proposal) is
// sent to the server in order; the server runs the same command and records it in the audit log. Changes by others
// arrive as live events and are replayed here; if anything is out of step, the project reloads from the server.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NOT_SENT = new Set(["load", "save"]);

export function installServerUI({ bus, toast }) {
  const TAB = `tab_${Math.random().toString(36).slice(2, 10)}`;
  let me = null, pid = null, role = null, es = null, remote = false, queue = Promise.resolve();
  const info = (h) => { $("#srvInfo").innerHTML = h; };
  const api = async (method, path, body) => { const r = await fetch(path, { method, credentials: "same-origin", headers: body !== undefined ? { "content-type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status }); return j; };
  const state = () => { $("#srvLoginRow").hidden = !!me; $("#srvIn").hidden = !me;
    $("#srvState").innerHTML = !me ? "Sign in to work on shared projects." : `Signed in as <b>${esc(me.email)}</b>${pid ? ` · shared project open (${esc(role)}); changes save to the server` : " · working locally"}`; };
  async function projects() { const { projects } = await api("GET", "/api/projects"); $("#srvProjects").innerHTML = projects.length ? projects.map((p) => `<option value="${esc(p.id)}"${p.id === pid ? " selected" : ""}>${esc(p.name)} (${esc(p.role)})</option>`).join("") : "<option value=''>No shared projects yet</option>"; }

  // load a server snapshot into this tab without sending it back
  function adopt(snap) {
    remote = true; try { bus.execute({ name: "load_project", args: { project: snap }, actor: "human", apply: true });
      bus.undoStack = []; bus.redoStack = []; bus.rev = snap.rev || 0; bus.log = snap.log || []; bus.history = Array.from({ length: bus.rev }, () => ({ added: [], removed: [], modified: [] }));
      bus.emit({ type: "applied", entry: { name: "load_project", args: {} } }); } finally { remote = false; }
  }
  async function resync(why) { if (!pid) return; const g = await api("GET", `/api/projects/${pid}`); role = g.role; adopt(g.snapshot); if (why) info(why); state(); }
  async function open(id) {
    const g = await api("GET", `/api/projects/${id}`); pid = id; role = g.role; adopt(g.snapshot); es?.close();
    es = new EventSource(`/api/projects/${id}/events`);
    es.onmessage = (m) => { const ev = JSON.parse(m.data);
      // (re)connect: let this tab's pending changes reach the server first, then compare with the server's current
      // revision and reload only if they still differ (a pending edit can put this tab ahead of the hello revision)
      if (ev.type === "hello") { const target = pid; queue = queue.then(async () => { if (pid !== target) return;
        const g = await api("GET", `/api/projects/${target}`); if (pid === target && g.project.rev !== bus.rev) { role = g.role; adopt(g.snapshot); info("Caught up with changes made while this tab was disconnected."); state(); } }).catch(() => {}); return; }
      if (ev.type === "command") { if (ev.entry.origin === TAB) return;
        if (ev.rev !== bus.rev + 1) return void resync("Reloaded from the server to stay in step.");
        remote = true; try { bus.execute({ ...ev.entry, id: `${ev.entry.id}:r`, apply: true }); } finally { remote = false; }
        if (bus.rev !== ev.rev) resync("Reloaded from the server to stay in step."); else toast?.(`${ev.by}: ${ev.entry.name}`); }
      if (ev.type === "proposal") toast?.(`An agent proposed ${ev.name} on the server: review it in the log`); };
    es.onerror = () => info("Live updates paused (offline?). They resume automatically; the project reloads if it fell behind.");
    state(); info(`Opened <b>${esc(g.project.name)}</b> at revision ${g.project.rev}.`);
  }
  // forward local changes, in order
  bus.on((ev) => {
    if (ev.type !== "applied" || remote || !pid || !ev.entry?.name || NOT_SENT.has(ev.entry.name)) return;
    const targetPid = pid; const e = ev.entry; const body = { id: e.id, name: e.name, args: e.args || {}, rev: e.rev - 1, session: e.session ?? null, origin: TAB }; // keep the undo session; the tab travels separately
    queue = queue.then(async () => { if (pid !== targetPid) return; try { const r = await api("POST", `/api/projects/${targetPid}/commands`, body);
      if (pid === targetPid && !r.ok) await resync(`The server did not accept ${esc(e.name)}: ${esc(r.refusals?.[0]?.message || "refused")}. Reloaded the shared version.`); }
      catch (err) { if (pid !== targetPid) return; await resync(`Not saved to the server: ${esc(err.message)}. Reloaded the shared version.`).catch(() => info(`Not saved to the server: ${esc(err.message)}. You may be offline: keep working and save a local copy.`)); } });
  });

  $("#srvLogin").onclick = async () => { try { me = (await api("POST", "/api/login", { email: $("#srvEmail").value, password: $("#srvPass").value })).user; $("#srvPass").value = ""; state(); await projects(); info(""); } catch (e) { info(esc(e.message)); } };
  $("#srvPass").onkeydown = (e) => { if (e.key === "Enter") $("#srvLogin").click(); };
  $("#srvLogout").onclick = async () => { await api("POST", "/api/logout", {}).catch(() => {}); es?.close(); me = pid = role = null; state(); info("Signed out. The project stays open here as a local copy."); };
  $("#srvOpen").onclick = () => { const id = $("#srvProjects").value; if (id) open(id).catch((e) => info(esc(e.message))); };
  $("#srvShare").onclick = async () => { const name = prompt("Name for the shared project", bus.model?.data?.name || "Project"); if (!name) return;
    try { const { project } = await api("POST", "/api/projects", { name, project: bus.saveProject() }); await projects(); await open(project.id); } catch (e) { info(esc(e.message)); } };
  $("#srvAdd").onclick = async () => { if (!pid) return info("Open a shared project first."); try { const { members } = await api("POST", `/api/projects/${pid}/members`, { email: $("#srvMember").value, role: $("#srvRole").value });
    info(members.map((m) => `${esc(m.email)}: ${esc(m.role)}`).join("<br>")); } catch (e) { info(esc(e.message)); } };
  $("#srvKey").onclick = async () => { if (!pid) return info("Open a shared project first."); try { const k = await api("POST", `/api/projects/${pid}/keys`, { label: "Power BI" });
    info(`Read-only key (shown once): <code>${esc(k.key)}</code><br>In Power BI: Get data → Web → Advanced, URL <code>${esc(location.origin)}/api/projects/${esc(pid)}/analytics/fact_activity.csv</code>, header <code>Authorization</code> = <code>Bearer &lt;key&gt;</code>. Tables: <a href="/api/projects/${esc(pid)}/analytics" target="_blank">list</a>.`); } catch (e) { info(esc(e.message)); } };
  $("#srvAudit").onclick = async () => { if (!pid) return info("Open a shared project first."); const { entries } = await api("GET", `/api/projects/${pid}/audit?limit=1000`); const last = entries.slice(-15).reverse();
    info(last.length ? last.map((e) => `${esc(e.at.slice(0, 16).replace("T", " "))} · ${esc(e.actor)} · ${esc(e.name)}`).join("<br>") : "No changes yet."); };

  // is there a server here?
  fetch("/api/health", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then(async (h) => {
    if (!h?.ok) { $("#srvState").textContent = "This copy runs without a team server. Projects save on this device; see docs/SERVER.md to host one."; return; }
    try { me = (await api("GET", "/api/me")).user; await projects(); } catch { me = null; } state();
  });
}

// "Status and requests": a button in the footer and one dialog, both made here so the page markup stays untouched.
//   Updates             this build, whether a newer one is live (with Reload), latest commits, release, deploy, open PRs
//   Request a feature   the four questions of the GitHub form; open requests others have made, with votes
//   People              on a team server, for admins: who signed in, when they were last seen, what they changed
// The live check reads version.txt beside the app every few minutes while the tab is visible; repository details come
// from the public GitHub API through a ten-minute cache. See repo-status.js and feedback.js for what is read and kept.
import { BUILD, REPO, ago, cachedRepoStatus, compareBuild, deployedVersion } from "./repo-status.js";
import { STAGES, LIMITS, checkRequest, issueUrl, myRequests, rememberRequest } from "./feedback.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const a = (url, label) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${label}</a>` : label);
const CHECK_MS = 5 * 60e3, REPO_MS = 10 * 60e3;

const CSS = `
#bjStatusBtn{font:inherit;color:inherit;background:none;border:1px solid var(--line,#3a4048);border-radius:10px;padding:1px 9px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
#bjStatusBtn:hover{color:var(--text,#fff)}#bjStatusBtn i{width:7px;height:7px;border-radius:50%;background:#5a6370;display:inline-block}
#bjStatusBtn.current i{background:#3fb950}#bjStatusBtn.behind i{background:#ff9a4d;box-shadow:0 0 0 3px rgba(255,154,77,.25)}
#bjStatusBtn.float{position:fixed;right:10px;bottom:10px;z-index:30;background:var(--bg,#0b0d10);color:var(--muted,#9aa1aa);font-size:11.5px}
#bjStatus{max-width:720px;width:92vw;max-height:86vh;padding:0;background:var(--panel,#16191e);color:var(--text,#e6e8eb);border:1px solid var(--line,#3a4048);border-radius:10px;font-size:13px;line-height:1.5}
#bjStatus::backdrop{background:rgba(0,0,0,.5)}
#bjStatus header{display:flex;align-items:center;gap:6px;padding:10px 14px;border-bottom:1px solid var(--line,#3a4048);position:sticky;top:0;background:inherit}
#bjStatus header b{margin-right:8px}#bjStatus header .grow{flex:1}
#bjStatus button{font:inherit;color:inherit;background:var(--bg,#0b0d10);border:1px solid var(--line,#3a4048);border-radius:6px;padding:5px 11px;cursor:pointer}
#bjStatus button:hover{border-color:#ff7a1a}#bjStatus button[aria-selected=true]{border-color:#ff7a1a;color:#ff9a4d}
#bjStatus button.go{background:#ff7a1a;border-color:#ff7a1a;color:#111;font-weight:600}
#bjStatus .body{padding:12px 16px 16px;overflow:auto}
#bjStatus h3{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted,#9aa1aa);margin:16px 0 6px}
#bjStatus h3:first-child{margin-top:0}
#bjStatus a{color:#ff9a4d}#bjStatus code{font-size:12px;color:var(--muted,#9aa1aa)}
#bjStatus .card{border:1px solid var(--line,#3a4048);border-radius:8px;padding:10px 12px;background:var(--bg,#0b0d10)}
#bjStatus .card.new{border-color:#ff7a1a}
#bjStatus .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
#bjStatus ul{list-style:none;margin:0;padding:0}#bjStatus li{padding:5px 0;border-bottom:1px solid var(--line,#2a2f36);display:flex;gap:10px;align-items:baseline}
#bjStatus li:last-child{border-bottom:0}#bjStatus li .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#bjStatus .m{color:var(--muted,#9aa1aa);font-size:12px;white-space:nowrap}#bjStatus p.m{white-space:normal}
#bjStatus .pill{font-size:11px;border:1px solid var(--line,#3a4048);border-radius:9px;padding:0 7px;white-space:nowrap}
#bjStatus .pill.ok{color:#3fb950;border-color:#3fb950}#bjStatus .pill.bad{color:#f85149;border-color:#f85149}#bjStatus .pill.run{color:#ff9a4d;border-color:#ff9a4d}
#bjStatus label{display:block;margin:10px 0 3px;color:var(--muted,#9aa1aa)}
#bjStatus textarea,#bjStatus select,#bjStatus input{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:var(--bg,#0b0d10);border:1px solid var(--line,#3a4048);border-radius:6px;padding:6px 8px}
#bjStatus table{width:100%;border-collapse:collapse}#bjStatus th,#bjStatus td{text-align:left;padding:5px 8px 5px 0;border-bottom:1px solid var(--line,#2a2f36);white-space:nowrap}
#bjStatus th{color:var(--muted,#9aa1aa);font-weight:500;font-size:12px}
#bjStatus .bars{display:flex;align-items:flex-end;gap:2px;height:48px}#bjStatus .bars span{flex:1;background:#ff7a1a;min-height:1px;border-radius:1px 1px 0 0}
#bjStatus .err{color:#f85149}`;

// the same small notice as the rest of the app (#toast, styled in style.css)
function notice(msg) { let n = document.getElementById("toast"); if (!n) { n = document.createElement("div"); n.id = "toast"; document.body.appendChild(n); }
  n.textContent = msg; n.className = "show"; clearTimeout(n._t); n._t = setTimeout(() => (n.className = ""), 4000); }

export function installStatusUI({ toast = notice } = {}) {
  if (document.getElementById("bjStatusBtn")) return;
  let store = null; try { store = window.localStorage; } catch { /* blocked: no cache, nothing remembered */ }
  const style = document.createElement("style"); style.textContent = CSS; document.head.appendChild(style);

  const btn = document.createElement("button"); btn.id = "bjStatusBtn"; btn.type = "button"; btn.title = "Status, updates and feature requests";
  const footer = document.querySelector("#status"); const anchor = footer?.querySelector("#gh");
  if (anchor) footer.insertBefore(btn, anchor); else if (footer) footer.appendChild(btn); else { btn.className = "float"; document.body.appendChild(btn); }

  const dlg = document.createElement("dialog"); dlg.id = "bjStatus"; dlg.setAttribute("aria-label", "Status and feature requests");
  dlg.innerHTML = `<header><b>BIMja status</b><span role="tablist" class="row" style="gap:6px">
      <button role="tab" data-tab="updates">Updates</button><button role="tab" data-tab="request">Request a feature</button><button role="tab" data-tab="people" hidden>People</button></span>
      <span class="grow"></span><button data-close aria-label="Close">Close</button></header><div class="body" aria-live="polite"></div>`;
  document.body.appendChild(dlg);
  const body = dlg.querySelector(".body");

  let live = null, repo = null, state = compareBuild(BUILD, ""), tab = "updates", me = null, timer = null, draft = { task: "", stage: "Design", idea: "", today: "" };
  const label = () => {
    btn.className = [btn.classList.contains("float") ? "float" : "", state].join(" ").trim();
    btn.innerHTML = `<i></i>${state === "behind" ? "Update available" : `v${esc(BUILD.version)}${BUILD.sha ? ` · ${esc(BUILD.sha.slice(0, 7))}` : ""}`}`;
  };

  // ---- live check: is a newer build deployed here?
  async function check({ quiet = true } = {}) {
    const v = await deployedVersion({ base: new URL(".", location.href).href });
    if (v) { const was = state; live = v; state = compareBuild(BUILD, v.sha); label();
      if (state === "behind" && was !== "behind") { toast("A new version of BIMja is live. Open Status to reload."); window.dispatchEvent(new CustomEvent("bimja:update-available", { detail: { sha: v.sha, version: v.version } })); } }
    else if (!quiet) label();
    if (dlg.open && tab === "updates") render();
  }
  async function loadRepo(force = false) { try { repo = await cachedRepoStatus({ store, force, maxAgeMs: REPO_MS }); } catch { /* keep what we have */ }
    // a public build without version.txt (an older deploy): compare with the newest commit that finished deploying
    if (!live && repo?.deploy?.state === "success" && BUILD.sha) { state = compareBuild(BUILD, repo.deploy.sha); label(); }
    if (dlg.open && tab !== "people") render(); }

  // ---- team server (same origin): who is signed in
  const api = async (method, path, data) => { const r = await fetch(path, { method, credentials: "same-origin", headers: data !== undefined ? { "content-type": "application/json" } : {}, body: data !== undefined ? JSON.stringify(data) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status }); return j; };
  let hasServer = null;
  async function whoAmI() {
    if (hasServer === false || !/^https?:$/.test(location.protocol)) return null;
    try { if (hasServer === null) { const h = await fetch("/api/health", { credentials: "same-origin" }); const j = h.ok && (h.headers.get("content-type") || "").includes("json") ? await h.json() : null; hasServer = !!j?.ok; }
      me = hasServer ? (await api("GET", "/api/me")).user : null; } catch { if (hasServer === null) hasServer = false; me = null; }
    dlg.querySelector('[data-tab="people"]').hidden = !me?.admin; return me;
  }

  // ---- views
  const pill = (s) => `<span class="pill ${s === "success" ? "ok" : ["failure", "timed_out", "startup_failure"].includes(s) ? "bad" : ["in_progress", "queued", "waiting", "pending"].includes(s) ? "run" : ""}">${esc({ success: "deployed", failure: "failed", in_progress: "deploying", queued: "queued", cancelled: "cancelled" }[s] || s || "unknown")}</span>`;
  function updates() {
    const b = BUILD, behind = state === "behind";
    const mine = `<div class="card${behind ? " new" : ""}"><div class="row"><div style="flex:1;min-width:220px">
        ${behind ? `<b>A newer version is live.</b> You are on <code>${esc(b.sha.slice(0, 7))}</code>; the live one is <code>${esc((live?.sha || repo?.deploy?.sha || "").slice(0, 7))}</code>${live?.time ? `, built ${esc(ago(live.time))}` : ""}. Save your project first, then reload.`
          : state === "current" ? `<b>You are on the latest version.</b> v${esc(b.version)} · <code>${esc(b.sha.slice(0, 7))}</code>${b.time ? ` · built ${esc(ago(b.time))}` : ""}`
          : `<b>v${esc(b.version)}</b>${b.sha ? ` · <code>${esc(b.sha.slice(0, 7))}</code>` : " · local build"}${b.time ? ` · built ${esc(ago(b.time))}` : ""}`}
        </div>${behind ? '<button class="go" data-act="reload">Reload now</button>' : '<button data-act="check">Check now</button>'}</div></div>`;
    if (!repo) return `${mine}<p class="m">Reading the repository…</p>`;
    const r = repo, e = r.errors || {};
    const miss = (k) => (e[k] ? `<p class="m">Not available: ${esc(e[k])}.</p>` : "");
    const facts = [
      r.deploy ? `Last deploy ${pill(r.deploy.state)} ${a(r.deploy.url, `<code>${esc(r.deploy.short)}</code>`)} <span class="m">${esc(ago(r.deploy.date))}</span>` : "",
      r.release ? `Release ${a(r.release.url, esc(r.release.name))} <span class="m">${esc(ago(r.release.date))}</span>` : e.release ? "" : "No release published yet",
      r.pulls ? `${a(`${r.url}/pulls`, `${r.pulls.length} open pull request${r.pulls.length === 1 ? "" : "s"}`)}` : "",
      r.openIssues !== null ? `${a(`${r.url}/issues`, `${r.openIssues} open issue${r.openIssues === 1 ? "" : "s"}`)}` : "",
    ].filter(Boolean);
    return `${mine}
      <h3>Repository</h3><div class="card"><div class="row" style="gap:6px 18px">${facts.map((f) => `<span>${f}</span>`).join("") || '<span class="m">No details could be read.</span>'}</div></div>${miss("deploy")}
      <h3>Latest changes on ${esc(r.branch)}</h3>${r.commits.length ? `<ul>${r.commits.map((c) => `<li><code>${a(c.url, esc(c.short))}</code><span class="t" title="${esc(c.message)}">${esc(c.message)}</span><span class="m">${esc(c.author)} · ${esc(ago(c.date))}</span>${compareBuild(b, c.sha) === "current" ? '<span class="pill ok">this build</span>' : ""}</li>`).join("")}</ul>` : miss("commits") || '<p class="m">No commits.</p>'}
      ${r.pulls?.length ? `<h3>In review</h3><ul>${r.pulls.slice(0, 8).map((p) => `<li><span class="m">#${p.number}</span><span class="t" title="${esc(p.title)}">${a(p.url, esc(p.title))}</span>${p.draft ? '<span class="pill">draft</span>' : ""}<span class="m">${esc(ago(p.updated))}</span></li>`).join("")}</ul>` : ""}
      <p class="m" style="margin-top:12px">${a(r.url, esc(r.repo))} · read ${esc(ago(r.at))}${r.stale ? " (GitHub could not be reached; showing the last answer)" : ""}${r.limited ? " · GitHub's hourly limit is used up for this network; details return within the hour" : ""} · <a href="#" data-act="refresh">Refresh</a></p>`;
  }
  function request() {
    const mineList = myRequests(store); const open = repo?.requests || [];
    return `<p style="margin:0 0 4px">Tell us what would help you deliver. ${me ? `It is saved with your name (<b>${esc(me.email)}</b>) on this server.` : "It opens as a filled-in issue on GitHub, where you press Submit (a free GitHub account is needed)."}</p>
      <form>
        <label for="bjTask">What project task are you trying to finish?</label><input id="bjTask" name="task" maxlength="${LIMITS.task}" placeholder="For example: issue a coordinated plant room drawing at RIBA Stage 4" value="${esc(draft.task)}" required>
        <label for="bjStage">Delivery stage</label><select id="bjStage" name="stage">${STAGES.map((s) => `<option${s === draft.stage ? " selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <label for="bjIdea">What would help?</label><textarea id="bjIdea" name="idea" rows="4" maxlength="${LIMITS.idea}" placeholder="How you would like BIMja to do it, and any standard it should follow" required>${esc(draft.idea)}</textarea>
        <label for="bjToday">How do you do this today? (optional)</label><textarea id="bjToday" name="today" rows="2" maxlength="${LIMITS.today}">${esc(draft.today)}</textarea>
        <p class="err" id="bjErr" hidden></p>
        <div class="row" style="margin-top:12px"><button class="go" type="submit">${me ? "Send request" : "Continue on GitHub"}</button>${me ? '<button type="button" data-act="github">Also open on GitHub</button>' : ""}<span class="m">Do not include client names or confidential project details.</span></div>
      </form>
      ${mineList.length ? `<h3>Your requests from this browser</h3><ul>${mineList.slice(0, 8).map((q) => `<li><span class="pill">${esc(q.stage)}</span><span class="t" title="${esc(q.idea)}">${esc(q.task)}</span><span class="m">${esc(q.saved ? "saved on the server" : "opened on GitHub")} · ${esc(ago(q.at))}</span></li>`).join("")}</ul>` : ""}
      <h3>Open requests</h3>${open.length ? `<ul>${open.slice(0, 12).map((i) => `<li><span class="m">#${i.number}</span><span class="t" title="${esc(i.title)}">${a(i.url, esc(i.title))}</span><span class="m">${i.votes ? `👍 ${i.votes} · ` : ""}${i.comments ? `${i.comments} comment${i.comments === 1 ? "" : "s"} · ` : ""}${esc(ago(i.created))}</span></li>`).join("")}</ul><p class="m">Open a request and add a 👍 to vote for it.</p>` : `<p class="m">${repo ? (repo.errors?.requests ? `Not available: ${esc(repo.errors.requests)}.` : "No open requests yet. Yours can be the first.") : "Reading requests…"}</p>`}`;
  }
  async function people() {
    body.innerHTML = '<p class="m">Reading the usage log…</p>';
    try {
      const [u, f] = await Promise.all([api("GET", "/api/admin/usage?days=30"), api("GET", "/api/feedback")]);
      if (tab !== "people") return;
      const max = Math.max(1, ...u.daily.map((d) => d.people)); const today = new Date().toISOString().slice(0, 10);
      const activeNow = u.people.filter((p) => p.last_seen && Date.now() - Date.parse(p.last_seen) < 5 * 60e3).length;
      body.innerHTML = `<div class="card"><div class="row" style="gap:6px 22px"><span><b>${u.people.length}</b> account${u.people.length === 1 ? "" : "s"}</span><span><b>${activeNow}</b> active in the last 5 minutes</span><span><b>${u.daily.find((d) => d.day === today)?.people || 0}</b> today</span><span><b>${u.people.filter((p) => p.active_days > 0).length}</b> in the last ${u.days} days</span></div>
          ${u.daily.length ? `<div class="bars" style="margin-top:10px" title="People per day">${u.daily.map((d) => `<span style="height:${Math.round((d.people / max) * 100)}%" title="${esc(d.day)}: ${d.people} ${d.people === 1 ? "person" : "people"}"></span>`).join("")}</div><div class="m">People per day, ${esc(u.daily[0].day)} to ${esc(u.daily[u.daily.length - 1].day)}</div>` : ""}</div>
        <h3>Who is using it (last ${u.days} days)</h3><div style="overflow:auto"><table><tr><th>Person</th><th>Last seen</th><th>Days active</th><th>Sign-ins</th><th>Changes</th><th>Projects</th><th>Requests</th></tr>
          ${u.people.map((p) => `<tr><td>${esc(p.name || p.email)}${p.name ? ` <span class="m">${esc(p.email)}</span>` : ""}${p.admin ? ' <span class="pill">admin</span>' : ""}${p.disabled ? ' <span class="pill bad">disabled</span>' : ""}</td><td>${p.last_seen ? esc(ago(p.last_seen)) : '<span class="m">never</span>'}</td><td>${p.active_days}</td><td>${p.sign_ins}</td><td>${p.changes}</td><td>${p.projects}</td><td>${p.requests}</td></tr>`).join("")}</table></div>
        ${u.commands.length ? `<h3>Most used commands</h3><div class="row" style="gap:6px">${u.commands.slice(0, 14).map((c) => `<span class="pill" title="${c.people} ${c.people === 1 ? "person" : "people"}">${esc(c.name)} × ${c.n}</span>`).join("")}</div>` : ""}
        <h3>Feature requests (${f.requests.length})</h3>${f.requests.length ? `<ul>${f.requests.map((q) => `<li style="flex-wrap:wrap"><span class="pill">${esc(q.stage)}</span><span class="t" title="${esc(q.idea)}"><b>${esc(q.task)}</b> <span class="m">${esc(q.idea)}</span></span><span class="m">${esc(q.name || q.email || "removed account")} · ${esc(ago(q.created))}</span>
            <select data-fb="${esc(q.id)}" style="width:auto" aria-label="Status">${["new", "planned", "done", "declined"].map((s) => `<option${s === q.status ? " selected" : ""}>${s}</option>`).join("")}</select></li>`).join("")}</ul>` : '<p class="m">None yet.</p>'}
        <p class="m" style="margin-top:12px">Times are counted per day in UTC. The log records the account, the day, first and last time seen and a request count; changes come from the project audit log. <a href="#" data-act="people">Refresh</a></p>`;
    } catch (e) { if (tab === "people") body.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  function render() {
    for (const t of dlg.querySelectorAll("[data-tab]")) t.setAttribute("aria-selected", String(t.dataset.tab === tab));
    if (tab === "people") return void people();
    if (tab === "request" && body.querySelector("form") && body.contains(document.activeElement)) return; // do not replace a form being typed in
    body.innerHTML = tab === "request" ? request() : updates();
  }
  const keep = () => { const f = body.querySelector("form"); if (f) draft = Object.fromEntries(new FormData(f)); };

  async function send(alsoGithub) {
    keep(); const c = checkRequest(draft); const err = body.querySelector("#bjErr");
    if (!c.ok) { err.textContent = c.error; err.hidden = false; return; }
    const url = issueUrl(c.request, REPO); let saved = false;
    // open the tab first, while the click still counts as the person's own action (pop-up blockers)
    if (!me || alsoGithub) window.open(url, "_blank", "noopener");
    if (me) { try { await api("POST", "/api/feedback", c.request); saved = true; } catch (e) { err.textContent = `Could not save on the server: ${e.message}`; err.hidden = false; if (!alsoGithub) return; } }
    rememberRequest(store, c.request, { saved });
    window.dispatchEvent(new CustomEvent("bimja:feature-requested", { detail: { stage: c.request.stage } })); // counted by usage stats (stage only)
    draft = { task: "", stage: c.request.stage, idea: "", today: "" }; document.activeElement?.blur?.(); render();
    toast(saved ? "Request saved. Thank you." : "Review the request on GitHub and press Submit. If no tab opened, allow pop-ups for BIMja.");
  }

  dlg.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab],[data-close],[data-act]"); if (!t) { if (e.target === dlg) dlg.close(); return; }
    if (t.dataset.close !== undefined) return dlg.close();
    if (t.dataset.tab) { keep(); tab = t.dataset.tab; document.activeElement?.blur?.(); return render(); }
    e.preventDefault();
    const act = t.dataset.act;
    if (act === "reload") location.reload();
    else if (act === "check") { t.textContent = "Checking…"; check({ quiet: false }); loadRepo(true); }
    else if (act === "refresh") loadRepo(true);
    else if (act === "github") send(true);
    else if (act === "people") people();
  });
  dlg.addEventListener("submit", (e) => { e.preventDefault(); send(false); });
  dlg.addEventListener("input", (e) => { if (e.target.closest?.("form")) keep(); }); // keep what is typed through refreshes and reopening
  dlg.addEventListener("change", async (e) => { const id = e.target.dataset?.fb; if (!id) return; try { await api("PATCH", `/api/feedback/${id}`, { status: e.target.value }); toast("Request updated"); } catch (er) { toast(er.message); } });

  async function open(which = "updates") { tab = which; if (!dlg.open) dlg.showModal(); render(); await whoAmI(); if (tab === "request") render(); check(); loadRepo(); }
  btn.addEventListener("click", () => open(state === "behind" ? "updates" : tab));

  // ---- keep it live: check on a timer while the tab is visible, and when the person comes back to it
  const tick = () => { if (document.visibilityState !== "visible" || navigator.onLine === false) return; check(); if (dlg.open) loadRepo(); };
  const start = () => { clearInterval(timer); timer = setInterval(tick, CHECK_MS); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") tick(); });
  addEventListener("online", tick);
  label(); start(); check();
  return { open, check, state: () => ({ state, build: BUILD, live, repo }) };
}

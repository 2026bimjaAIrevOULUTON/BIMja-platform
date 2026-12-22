// Brief workspace and the agent team: the brief, the team assembled from the project type, the responsibility
// matrix and the delivery progress bar.
import { STAGES, ROLES, PROJECT_TYPES } from "../agents/team.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function installTeamUI({ bus, run, toast }) {
  const busy = new Map(); // actor -> last activity time
  const team = () => bus.extra.team?.members || [];
  $("#briefType").innerHTML = Object.entries(PROJECT_TYPES).map(([k, v]) => `<option value="${k}">${esc(v.title)}</option>`).join("");

  function renderBrief() { const b = bus.extra.brief || {}; if (["briefName", "briefClient", "briefType", "briefLod"].includes(document.activeElement?.id)) return;
    $("#briefName").value = b.name || ""; $("#briefClient").value = b.client || ""; if (b.type) $("#briefType").value = b.type; if (b.lod_target) $("#briefLod").value = b.lod_target; }
  function renderTeam() {
    const ms = team(); const t = bus.extra.team; const now = Date.now();
    $("#teamAddRole").innerHTML = `<option value="">Add a specialist…</option>${Object.entries(ROLES).filter(([id]) => !ms.some((m) => m.id === id)).map(([id, r]) => `<option value="${id}">${esc(r.title)}</option>`).join("")}`;
    if (!ms.length) { $("#teamList").innerHTML = '<div class="note">No team yet. Choose the project type and assemble.</div>'; $("#raci").innerHTML = ""; return; }
    const depth = (m) => { let d = 0, p = m.parent; while (p && d < 3) { d++; p = ROLES[p]?.parent; } return d; };
    $("#teamList").innerHTML = `<div class="note">${esc(PROJECT_TYPES[t.type].title)} · ${ms.length} agents</div>` + STAGES.map((s) => { const here = ms.filter((m) => m.stage === s.id); if (!here.length) return "";
      return `<div class="team-stage">${esc(s.title)}</div>` + here.map((m) => { const d = depth(m), w = now - (busy.get(m.actor) || 0) < 2500;
        return `<div class="member ${d === 1 ? "sub" : d > 1 ? "sub2" : ""}" style="--who:${m.colour}"><span class="dot"></span><span class="t">${esc(m.title)}${m.discipline ? ` <span class="num">${m.discipline}</span>` : ""}<small>${esc(m.does)}</small></span>${w ? '<span class="busy">working</span>' : ""}${ROLES[m.id] && !["planner", "surveyor", "architect", "coordinator", "draftsman", "estimator", "asset_manager"].includes(m.id) ? `<button class="x" data-remove="${m.id}" title="Remove">✕</button>` : ""}</div>`; }).join(""); }).join("");
    run("responsibility_matrix", {}, { quiet: true }).then((r) => { if (!r.ok) return; const R = r.data; const cols = R.roles;
      $("#raci").innerHTML = `<table><tr><th></th>${cols.map((c) => `<th>${esc(c.title)}</th>`).join("")}</tr>${R.rows.map((row) => `<tr><td>${esc(row.deliverable)}</td>${cols.map((c) => `<td class="${row.raci[c.id] || ""}">${row.raci[c.id] || ""}</td>`).join("")}</tr>`).join("")}</table><div class="note">R responsible · A accountable · C consulted · I informed</div>`; });
  }
  async function renderStages() {
    const r = await run("delivery_status", {}, { quiet: true }); if (!r.ok) return; const cur = document.body.dataset.stage;
    $("#stageBar").innerHTML = r.data.stages.map((s, i) => `<button data-goto="${s.id}" data-stage="${s.id}" data-status="${s.status}" class="${s.id === cur ? "on" : ""}" title="${esc(s.title)}: ${s.status.replace("_", " ")} · lead: ${esc(s.lead)}"><b>${i + 1}. ${esc(s.title)}</b><small>${esc(s.lead)}</small></button>`).join("");
  }
  $("#briefSave").onclick = async () => { const r = await run("project_brief", { name: $("#briefName").value || undefined, client: $("#briefClient").value || undefined, type: $("#briefType").value, ...($("#briefLod").value ? { lod_target: +$("#briefLod").value } : {}) }); toast(r.ok ? "Brief saved" : r.refusals[0].message); };
  $("#teamAssemble").onclick = async () => { const r = await run("team_assemble", { type: $("#briefType").value }); toast(r.ok ? `${r.data.size} agents assembled for ${PROJECT_TYPES[r.data.type].title.toLowerCase()}` : r.refusals[0].message); };
  $("#teamAdd").onclick = async () => { const id = $("#teamAddRole").value; if (!id) return; const r = await run("team_assemble", { type: bus.extra.team?.type || $("#briefType").value, add: [id] }); if (!r.ok) toast(r.refusals[0].message); };
  $("#teamList").onclick = async (e) => { const x = e.target.closest("[data-remove]"); if (x) await run("team_assemble", { type: bus.extra.team.type, remove: [x.dataset.remove] }); };

  let pend = null; const refresh = () => { clearTimeout(pend); pend = setTimeout(() => { renderBrief(); renderTeam(); renderStages(); }, 80); };
  bus.on((ev) => { if (ev.type === "applied") { if (ev.entry?.actor?.startsWith("agent:")) { busy.set(ev.entry.actor, Date.now()); setTimeout(refresh, 2600); } refresh(); } });
  document.addEventListener("click", (e) => { if (e.target.closest("#subtabs, #stageBar")) setTimeout(renderStages, 0); });
  refresh();
  return { renderStages };
}

// The page's side of the agent link (the other side is mcp/link.mjs). Loaded after the first paint.
//   - a link from the agent's side (#bimja=ws://127.0.0.1:…) connects this tab; the pairing it carries is remembered here,
//     so from then on any open BIMja tab connects by itself as soon as an agent is running on this computer
//   - when the agent opens BIMja while a tab already has work in it, that tab takes the connection, not the new one
//   - one tab works with the agent at a time; the person can move it to another tab, choose whether changes wait for
//     Apply, or disconnect
// A page that was never paired does not contact this computer at all. The in-app chat's companion (mcp/bimja-agent.mjs)
// uses the same link format with a one-time address; its messages are passed on as "bimja-agent-msg".
import { byName } from "../commands/registry.js";

const SESSION = "bimja.agent.ws", PAIR = "bimja.link", DIRECT = "bimja.link.direct", CHOSEN = "bimja.link.chosen";
const ONE = /^ws:\/\/127\.0\.0\.1:\d+\/[\w-]+$/;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = (s, k, v) => { try { if (v === undefined) return s().getItem(k); if (v === null) s().removeItem(k); else s().setItem(k, v); } catch { /* private mode */ } return null; };
const local = () => localStorage, session = () => sessionStorage;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));
async function sign(key, text) { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text))); }
const label = (actor) => { const n = String(actor || "").replace(/^agent:/, ""); return /chatgpt/i.test(n) ? "ChatGPT" : /claude/i.test(n) ? "Claude" : /codex/i.test(n) ? "Codex" : /cursor/i.test(n) ? "Cursor" : n || "Agent"; };

export function installAgentLink({ bus, run, toast, link }) {
  const $ = (s) => document.querySelector(s);
  const chat = (window.__bimjaAgent = { connected: false, chat: null, send: () => false }); // the in-app chat's companion
  const me = (window.__bimjaLink = { connected: false, active: false, agents: [], direct: store(session, DIRECT) === "1", off: false });
  const tell = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));
  const hasWork = () => bus.rev > 0 || !!window.bimja?.summary?.();

  // ---------- the bar ----------
  const bar = document.createElement("div"); bar.id = "agentBar"; bar.hidden = true; bar.setAttribute("role", "status"); $("#view").appendChild(bar);
  const show = (html) => { bar.innerHTML = html; bar.hidden = !html; };
  const who = () => esc([...new Set(me.agents.map(label))].join(" and ") || "Agent");
  // After this window was disconnected from ChatGPT, another agent on this PC may show up here: say that it is not ChatGPT.
  const other = () => (wasChatgpt && !want && !me.agents.some((a) => /chatgpt/i.test(a)) ? ", a different agent on this PC (not ChatGPT)," : "");
  // The online link (chatgpt-online.js) is not an agent on this PC: when no such agent is connected, its state is said here.
  const online = () => { const o = window.__bimjaOnline, s = o?.state; return s === "ready" ? `<i class="live"></i><b>ChatGPT connected to this window</b><span title="What it asks and what BIMja answers passes through OpenAI and the relay">Online link. It can read and change the project open here.</span><label title="Material and presentation changes always wait for you">Changes <select data-direct><option value="">wait for Apply</option><option value="1"${me.direct ? " selected" : ""}>apply directly</option></select></label><button class="btn mini" data-online-off title="Disconnect this window from ChatGPT">Disconnect</button>`
    : s === "lost" ? `<b>ChatGPT's online link was lost. Trying again…</b><button class="btn mini" data-online-off>Disconnect</button>` : s === "replaced" ? `<b>ChatGPT now works in another BIMja window.</b><span>See Settings, ChatGPT connection.</span><button class="btn mini" data-hide>Close</button>` : ""; };
  addEventListener("bimja-online", () => { if (!me.connected) render(); });
  function render() {
    if (!me.connected) return show(online());
    const far = want && (me.tunnel === "bad" || me.tunnel === "wait"); // the tunnel behind this window has not reached OpenAI: said here as in Settings
    show(me.active ? `<i class="live"></i><b>${far ? (me.tunnel === "bad" ? "ChatGPT is not connected: the tunnel has not reached OpenAI" : "Connecting ChatGPT to this window…") : `${who()}${other()} connected${want ? " to this window" : ""}`}</b>${far ? `<span>${me.tunnel === "bad" ? "See Settings, ChatGPT connection." : ""}</span>` : want ? `<span title="What it asks and what BIMja answers passes through OpenAI">It can read and change ${esc(document.title.replace(/ — BIMja$/, "") === document.title ? "the project open here" : `the project open here (${document.title.replace(/ — BIMja$/, "")})`)}.</span>` : ""}<label title="Material and presentation changes always wait for you">Changes <select data-direct><option value="">wait for Apply</option><option value="1"${me.direct ? " selected" : ""}>apply directly</option></select></label><button class="btn mini" data-off title="Disconnect this tab from the agent">Disconnect</button>`
      : `<b>${who()}${other()} is working in another BIMja tab</b><button class="btn mini" data-use>Use this tab</button>`);
  }
  bar.addEventListener("change", (e) => { if (!e.target.matches("[data-direct]")) return; me.direct = !!e.target.value; store(session, DIRECT, me.direct ? "1" : null); toast(me.direct ? "The agent's changes now apply at once. Undo reverses them." : "The agent's changes now wait for you in Activity."); });
  bar.addEventListener("click", (e) => {
    if (e.target.closest("[data-use]")) { me.off = false; if (me.connected) sock?.send(JSON.stringify({ type: "use" })); else if (handed) { const u = handed; handed = null; claim = true; open(u); } }
    if (e.target.closest("[data-off]") && want) { me.release(); return toast("Disconnected. ChatGPT can no longer read or change this window. To stop the tunnel too: Settings, ChatGPT connection."); }
    if (e.target.closest("[data-off]")) { me.off = true; store(local, PAIR, null); sock?.close(); toast("Disconnected. The agent can open BIMja again when it needs it."); }
    if (e.target.closest("[data-online-off]")) { window.__bimjaOnline?.disconnect(); return toast("Disconnected. ChatGPT can no longer read or change this window."); }
    if (e.target.closest("[data-hide]")) show("");
  });

  // ---------- commands from the agent ----------
  async function execute(ws, msg, fallback) {
    const c = msg.cmd || {}; const spec = byName[c.name];
    const actor = /^agent:[\w.-]{1,40}$/.test(c.actor || "") ? c.actor : fallback; // always an agent, whatever arrives
    if (spec && spec.kind !== "read") $("#welcome").hidden = true;
    // An empty drafting sheet would hide the site or the view the agent is working on.
    if (spec && ["geo", "site", "view"].includes(spec.domain) && spec.kind !== "read" && $("#plan")?.hidden === false && !bus.model.elements.length) $("#viewMode").click();
    let result; try { result = await run(c.name, c.args || {}, { actor, dry_run: c.dry_run, apply: c.apply || me.direct, rev: c.rev, session: c.session, id: c.id }); }
    catch (e) { result = { ok: false, rev: bus.rev, changed: [], refusals: [{ code: "bad_arg", message: e.message }] }; }
    if (ws.readyState === 1) ws.send(JSON.stringify({ id: msg.id, result }));
  }

  // ---------- connections ----------
  let sock = null, timer = null, handed = null, claim = false, want = null, wasChatgpt = false; // want: the address of the agent this window was chosen for
  const pairing = () => { try { const p = JSON.parse(store(local, PAIR)); return Number.isInteger(p?.port) && /^[\w-]{24,}$/.test(p.key) ? p : null; } catch { return null; } };
  /** `url` carries its own token (a link); without it the remembered pairing is used, and both sides prove they hold it. */
  function open(url, quiet) {
    const p = url ? null : pairing(); if (!url && (!p || !crypto.subtle)) return;
    let ws, actor = "agent:mcp", companion = false, opened = false; const mine = nonce();
    try { ws = new WebSocket(url || `ws://127.0.0.1:${p.port}/link`); } catch (e) { return show(`Agent connection blocked: ${esc(e.message)}`); }
    if (url && !quiet) show("Connecting agent…"); if (!url || quiet) sock = ws;
    if (p) ws.onopen = () => ws.send(JSON.stringify({ nonce: mine }));
    ws.onmessage = async (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (p && !opened) {
        if (m.type === "challenge") { if (m.proof !== await sign(p.key, `hub:${mine}`)) return ws.close(); return ws.send(JSON.stringify({ proof: await sign(p.key, `tab:${m.nonce}`) })); }
        if (m.type !== "hello") return;
      }
      if (m.type === "hello") {
        opened = true; actor = String(m.actor || actor).slice(0, 48);
        if (m.chat) { companion = true; store(session, SESSION, url); if (!me.connected) show(""); Object.assign(chat, { connected: true, chat: m.chat, send: (o) => { if (ws.readyState !== 1) return false; ws.send(JSON.stringify(o)); return true; } }); tell("bimja-agent-state", chat); return; }
        if (sock && sock !== ws) { sock.onclose = null; sock.close(); }
        sock = ws; clearTimeout(timer); me.off = false; Object.assign(me, { connected: true, active: true, agents: [actor] });
        if (m.pair) store(local, PAIR, JSON.stringify(m.pair)); else if (url && !quiet) store(session, SESSION, url);
        post({ type: "took" }); if (claim) { claim = false; ws.send(JSON.stringify({ type: "use" })); } render(); if (quiet) tell("bimja-link-chosen", me); toast(`${label(actor)} connected`); return;
      }
      if (!opened) return;
      if (m.type === "role") { Object.assign(me, { active: !!m.active, agents: (m.agents || []).map(String) }); return render(); }
      if (m.type === "execute") return execute(ws, m, actor);
      tell("bimja-agent-msg", m);
    };
    ws.onclose = (ev) => {
      if (companion) { Object.assign(chat, { connected: false, send: () => false }); tell("bimja-agent-state", chat); if (ev.code !== 4000) retryUrl(url, 0); return; } // 4000: another tab took over
      const was = sock === ws && me.connected; if (sock === ws) { sock = null; Object.assign(me, { connected: false, active: false }); }
      if (ev.code === 4003) store(local, PAIR, null); // paired with another user's or an older key
      if (quiet) { if (was) { render(); tell("bimja-link-chosen", me); } }
      else if (url && !opened) { store(session, SESSION, null); show(`Could not reach the agent. Is it still running? If the browser asks to allow local network access, allow it. <button class="btn mini" data-hide>Close</button>`); }
      else if (was || url) show("");
      if (ev.code !== 4000) again();
    };
  }
  const retryUrl = (url, n) => { if (n < 20) setTimeout(() => { if (!chat.connected) { open(url); } }, Math.min(1000 * 2 ** n, 8000)); };
  // A paired tab looks for the agent every few seconds, and at once when the person comes back to it.
  // The worker keeps the time: browsers slow a hidden tab's own timers to one a minute, and the agent would open a second tab.
  // Browsers also hold back a WebSocket for seconds after many failed ones, so an app on this computer first asks with a plain
  // request whether anything answers on the port. The hosted app does not: there a request could raise a permission question.
  const near = /^(localhost|127\.0\.0\.1)$/.test(location.hostname); let asking = false;
  const look = async () => {
    if (want || me.off || me.connected || sock || asking || !pairing()) return; // a window chosen for ChatGPT takes no other agent
    if (near) { asking = true; try { await fetch(`http://127.0.0.1:${pairing().port}/ping`, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(4000) }); } catch { return again(); } finally { asking = false; } if (want || me.off || me.connected || sock || !pairing()) return; }
    clearTimeout(timer); open();
  };
  let clock = null; try { clock = new Worker(URL.createObjectURL(new Blob(["onmessage=()=>setTimeout(postMessage,2000,0)"]))); clock.onmessage = look; clock.onerror = () => { clock = null; }; } catch { /* its own timer does */ }
  function again() { clearTimeout(timer); if (want || me.off || me.connected || !pairing()) return; clock?.postMessage(0); timer = setTimeout(look, clock ? 5000 : 2000); }
  const now = () => { if (!document.hidden) look(); };
  addEventListener("focus", now); document.addEventListener("visibilitychange", now);

  // ---------- a window the person chose (Settings, ChatGPT connection) ----------
  // The address comes from the start window on this computer and is good for one connection of the tunnel. This window keeps
  // looking for the agent behind it (it starts when the tunnel does, and again after a restart) until the person lets go.
  // The worker keeps the time, as above. Kept for this tab only, so a reload stays connected and another tab never is.
  let seeker = null, seeking = false;
  async function seek() {
    if (!want || me.connected || sock || seeking) return; seeking = true;
    try { await fetch(`http://127.0.0.1:${new URL(want).port}/ping`, { mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(3000) }); if (want && !me.connected && !sock) open(want, true); }
    catch { /* not started yet */ } finally { seeking = false; }
  }
  Object.defineProperty(me, "chosenAt", { get: () => want || "" }); // the address this window was chosen for: Settings asks the start window whose it is after a reload
  me.choose = (url) => { if (!ONE.test(url || "")) return false; if (want !== url && sock) { sock.onclose = null; sock.close(); sock = null; Object.assign(me, { connected: false, active: false }); }
    want = url; me.chosen = true; me.off = false; store(session, CHOSEN, url); seeker?.terminate(); seeker = null;
    try { seeker = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),2000)"]))); seeker.onmessage = seek; } catch { seeker = { terminate: clearInterval.bind(null, setInterval(seek, 2000)) }; }
    seek(); return true; };
  me.tunnel = ""; me.setTunnel = (s) => { if (me.tunnel !== s) { me.tunnel = s; render(); } }; // "ok", "wait", "bad" or "" (not known), from Settings
  me.release = () => { const s = sock; wasChatgpt = wasChatgpt || !!want; want = null; me.chosen = false; store(session, CHOSEN, null); seeker?.terminate(); seeker = null; if (s) s.close(); else render(); tell("bimja-link-chosen", me); };

  // ---------- other BIMja tabs in this browser ----------
  const bc = typeof BroadcastChannel === "function" ? new BroadcastChannel("bimja-link") : null; const post = (m) => bc?.postMessage(m);
  const tabId = nonce(); let answered = null, taken = null;
  if (bc) bc.onmessage = ({ data: m }) => {
    if (want && (m.type === "anyone" || m.type === "take")) return; // a window chosen for ChatGPT is not offered to, or taken by, another agent
    if (m.type === "anyone") { if (!me.off && hasWork()) post({ type: "here", id: m.id, tab: tabId }); }
    else if (m.type === "here") answered?.(m);
    else if (m.type === "take") { if (m.to !== tabId) return; if (me.connected) return post({ type: "took" }); if (sock) { sock.onclose = null; sock.close(); sock = null; } open(m.url); }
    else if (m.type === "took") taken?.();
  };
  async function arrive(url, pair) {
    if (!pair || !bc || hasWork()) return open(url);
    const id = nonce(); const other = await new Promise((r) => { answered = (m) => m.id === id && r(m.tab); post({ type: "anyone", id }); setTimeout(() => r(null), 600); }); answered = null;
    if (!other) return open(url);
    const ok = await new Promise((r) => { taken = () => r(true); post({ type: "take", to: other, url }); setTimeout(() => r(false), 5000); }); taken = null;
    if (!ok) return open(url);
    handed = url; show(`<b>The agent is connected to the BIMja tab you already had open.</b> You can close this one. <button class="btn mini" data-use>Use this tab</button>`);
  }

  if (window.__bimjaOnline) render(); // the online link may have connected before this file was loaded
  const kept = store(session, CHOSEN);
  if (link) { store(session, CHOSEN, null); arrive(link.url, link.pair); } // a link the person opened in this tab replaces an earlier choice
  else if (ONE.test(kept || "")) me.choose(kept);
  else { const s = store(session, SESSION); if (s && /^ws:\/\/(?:127\.0\.0\.1|localhost):\d+\/[\w-]+$/.test(s)) open(s); if (pairing()) look(); }
  return me;
}

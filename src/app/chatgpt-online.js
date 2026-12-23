// ChatGPT's online link, the page's side: this window holds a WebSocket to a BIMja relay (relay/), and ChatGPT's
// "Server URL" connection reaches the relay with the same link key. No tunnel, no OpenAI key, nothing installed.
// The relay passes a tool call to this window, which runs it (chatgpt-tools.js) and answers.
//   - The link key is made in this browser and kept in localStorage with the relay's address, so the plugin made in
//     ChatGPT keeps working on later days. "New key" makes the old one useless.
//   - A window is connected only when the person presses Connect in it (kept for this tab across a reload, never for
//     another tab). One window per key: a second one takes the link and the first is told.
//   - ChatGPT signs in at the relay (relay/oauth.mjs): the person pastes the link key on the relay's page while this
//     window is connected, and ChatGPT gets a token of its own. "Sign ChatGPT out" ends those tokens, the key stays.
//   - What ChatGPT asks and what BIMja answers passes through OpenAI and through the relay's host.
import { INSTRUCTIONS, TOOLS, VERSION, callTool } from "./chatgpt-tools.js";

const STORE = "bimja.online", WANT = "bimja.online.on";
export const DEFAULT_RELAY = ""; // a relay address to offer when none was typed; empty until one is deployed for everyone
const KEY = /^bimja_[A-Za-z0-9_-]{43}$/;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const newKey = () => `bimja_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
/** A relay address as typed, brought to its origin. HTTPS only, except on this computer (tests, a relay of your own). */
export function relayOf(typed) {
  let u; try { u = new URL(String(typed || "").trim()); } catch { return ""; }
  const near = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  return u.protocol === "https:" || (u.protocol === "http:" && near) ? u.origin : "";
}
/** Whether this tab asked to be connected (read at start by layout-ui.js, before this file is loaded). */
export const wanted = (session = globalThis.sessionStorage) => { try { return session.getItem(WANT) === "1"; } catch { return false; } };

/**
 * The link. `run(name, args, opts)` runs a command in this window; `direct()` says whether changes apply at once.
 * `local` and `session` are Storage-like; `WS` a WebSocket constructor. `onChange()` is called when `state` changes.
 * state: "off" | "connecting" | "ready" | "lost" (trying again) | "replaced" | "refused" | "unreachable"
 */
export function onlineLink({ run, direct = () => false, local = globalThis.localStorage, session = globalThis.sessionStorage, WS = globalThis.WebSocket, onChange = () => {}, retryMs = 1000 } = {}) {
  const read = () => { try { const j = JSON.parse(local.getItem(STORE) || "{}"); return { relay: relayOf(j.relay), key: KEY.test(j.key || "") ? j.key : "" }; } catch { return { relay: "", key: "" }; } };
  const write = (v) => { try { local.setItem(STORE, JSON.stringify(v)); } catch { /* private mode: the key lasts for this page only */ } };
  const flag = (on) => { try { if (on) session.setItem(WANT, "1"); else session.removeItem(WANT); } catch { /* private mode */ } };
  let cfg = read(), ws = null, want = false, tries = 0, timer = null, beat = null, opened = false;
  const me = { state: "off", seen: null, calls: 0, signedIn: 0,
    get relay() { return cfg.relay; }, get key() { return cfg.key; },
    /** The address for ChatGPT's "Server URL", and the same with the key in it for a client that can send no key. */
    get url() { return cfg.relay ? `${cfg.relay}/mcp` : ""; }, get urlWithKey() { return cfg.relay && cfg.key ? `${cfg.relay}/mcp/${cfg.key}` : ""; },
    connect(typed) {
      const relay = relayOf(typed ?? cfg.relay); if (!relay) return false;
      cfg = { relay, key: cfg.key || newKey() }; write(cfg); want = true; flag(true); tries = 0; open(); return true;
    },
    disconnect() { want = false; flag(false); clearTimeout(timer); const s = ws; ws = null; set("off"); try { s?.close(1000, "disconnected"); } catch { /* closed */ } },
    /** A new key: the plugin made in ChatGPT with the old one stops working, here and for anyone who had the old key. */
    renew() { const on = want; me.disconnect(); cfg = { relay: cfg.relay, key: newKey() }; write(cfg); if (on) me.connect(); else onChange(); },
    /** Ends every sign-in ChatGPT holds for this link; the key and this window's connection stay. */
    signOut() { try { if (me.state === "ready") { ws.send(JSON.stringify({ type: "signout" })); return true; } } catch { /* closing */ } return false; },
    resume() { if (wanted(session) && cfg.relay && cfg.key && me.state === "off") me.connect(); },
  };
  function set(state) { if (me.state !== state) { me.state = state; onChange(); } }
  async function open() {
    clearTimeout(timer); clearInterval(beat); if (!want) return;
    const { relay, key } = cfg, mine = { closed: false }; let sock;
    set(tries ? "lost" : "connecting"); opened = false;
    try { const room = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))); if (!want || cfg.key !== key) return; sock = new WS(`${relay.replace(/^http/, "ws")}/window/${room}`); }
    catch { return again(); }
    try { ws?.close(); } catch { /* closed */ } ws = sock;
    sock.onopen = () => sock.send(JSON.stringify({ type: "hello", v: 1, key, tools: TOOLS, instructions: INSTRUCTIONS, version: VERSION }));
    sock.onmessage = (ev) => {
      if (ev.data === "pong" || ws !== sock) return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === "ready") { opened = true; tries = 0; clearInterval(beat); beat = setInterval(() => { try { sock.send("ping"); } catch { /* closing */ } }, 25000); beat.unref?.(); me.signedIn = Number(m.signedIn) || 0; if (me.state === "ready") onChange(); return set("ready"); }
      if (m.type === "auth") { me.signedIn = Number(m.signedIn) || 0; return onChange(); }
      if (m.type === "seen") { me.seen = { what: String(m.what || ""), client: String(m.client || "").slice(0, 40), at: Date.now() }; return onChange(); }
      if (m.type === "call" && typeof m.id === "string") {
        me.calls++; me.seen = { what: "call", client: me.seen?.client || "", at: Date.now() }; onChange();
        callTool(String(m.name || ""), m.arguments, { run, direct }).then((result) => { if (sock.readyState === 1) sock.send(JSON.stringify({ type: "result", id: m.id, result })); });
      }
    };
    sock.onerror = () => {};
    sock.onclose = (ev) => {
      if (mine.closed) return; mine.closed = true; clearInterval(beat); if (ws !== sock) return; ws = null;
      if (!want) return set("off");
      if (ev.code === 4409) { want = false; flag(false); return set("replaced"); } // another BIMja window took the link
      if (ev.code === 4401) { want = false; flag(false); return set("refused"); }
      again(!opened);
    };
  }
  // A relay that never answered is said so after a few tries; a link that was working keeps trying quietly.
  function again(never) { tries++; if (never && tries >= 4) { want = false; flag(false); return set("unreachable"); } set("lost"); timer = setTimeout(open, Math.min(retryMs * 2 ** (tries - 1), 15000)); timer.unref?.(); }
  return me;
}

// ---------- the section in Settings, ChatGPT connection ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const WORDS = { off: "Not connected", connecting: "Connecting to the relay…", ready: "This window is connected to the relay", lost: "The connection to the relay was lost. Trying again…",
  replaced: "Not connected: another BIMja window took this link", refused: "Not connected: the relay refused this key", unreachable: "Not connected: no relay answered at this address" };

/** Builds the online link's part of the section inside `host` and returns the link (one per page). */
export function mountOnline(host) {
  const field = "width:100%;box-sizing:border-box;padding:6px;background:var(--sunk,#060607);color:inherit;border:1px solid var(--line-2,#36363e);border-radius:6px";
  host.innerHTML = `
    <h4 style="margin:14px 0 6px;padding-top:12px;border-top:1px solid var(--line-2,#36363e)">Online link: no tunnel, no OpenAI key</h4>
    <p id="olState" style="margin:0 0 6px"></p>
    <form id="olForm" autocomplete="off">
      <label style="display:block;margin:6px 0">Relay address<input id="olRelay" spellcheck="false" placeholder="https://bimja-relay.your-name.workers.dev" style="${field};font:12px var(--mono,monospace)"></label>
      <div class="row"><button class="btn primary" id="olGo" type="submit">Connect this window</button><button class="btn" id="olStop" type="button" hidden>Disconnect</button><button class="btn ghost" id="olOut" type="button" hidden title="Ends ChatGPT's sign-in to this link; the key stays">Sign ChatGPT out</button><button class="btn ghost" id="olNew" type="button" title="Makes the old key useless">New key</button></div>
    </form>
    <div id="olGive" hidden style="margin:8px 0 0">
      <label style="display:block;margin:6px 0">Server URL, for ChatGPT<span class="row"><input id="olUrl" readonly style="${field};font:12px var(--mono,monospace)"><button class="btn mini" type="button" data-copy="url">Copy</button></span></label>
      <label style="display:block;margin:6px 0">Link key, for the sign-in page that ChatGPT opens<span class="row"><input id="olKey" readonly type="password" style="${field};font:12px var(--mono,monospace)"><button class="btn mini" type="button" data-copy="key">Copy</button></span></label>
      <p style="margin:6px 0 0">If the sign-in does not work in your ChatGPT: <button class="btn mini ghost" type="button" data-copy="urlWithKey">Copy the address with the key in it</button> and use that as the Server URL with No authentication. Whoever has that address has this window, so never share a plugin made with it.</p>
    </div>
    <p id="olHint" role="alert" hidden style="margin:8px 0 0;color:var(--med,#e8b339)"></p>
    <p id="olHelp" style="margin:8px 0 0"></p>
    <p class="note">ChatGPT reaches this window through a relay on the internet, so it needs neither the start file nor OpenAI's tunnel. ChatGPT signs in with the link key and then holds a sign-in of its own; whoever holds the key can sign in and then read and change the project open in the connected window, so treat it like a password. Sign ChatGPT out ends the sign-ins, New key ends the key too. The key and the relay address are kept in this browser. What ChatGPT asks and what BIMja answers passes through OpenAI and through the relay's host: do not connect a window with a project that must stay on this PC.</p>`;
  const $ = (s) => host.querySelector(s); let hint = "";
  const lk = () => window.__bimjaLink || {};
  const link = (window.__bimjaOnline ||= onlineLink({
    run: (n, args, o) => window.bimja.run(n, args, { actor: "agent:chatgpt", ...o }), direct: () => !!lk().direct,
    onChange: () => window.dispatchEvent(new CustomEvent("bimja-online")),
  }));
  function render() {
    const s = link.state, on = s === "ready", busy = s === "connecting" || s === "lost";
    const signed = on ? (link.signedIn ? ` ChatGPT is signed in to this link${link.signedIn > 1 ? ` (${link.signedIn} sign-ins)` : ""}.` : " ChatGPT is not signed in yet.") : "";
    const seen = link.seen ? ` ChatGPT last reached it at ${new Date(link.seen.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${link.calls ? ` (${link.calls} tool call${link.calls > 1 ? "s" : ""})` : ""}.` : on ? " ChatGPT has not called yet." : "";
    $("#olState").innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${on ? "var(--ok,#46c37b)" : busy ? "var(--med,#e8b339)" : "var(--faint,#6f6c6a)"}"></span> <b>${esc(WORDS[s])}</b>${esc(signed)}${esc(seen)}`; $("#olOut").hidden = !(on && link.signedIn);
    if (document.activeElement !== $("#olRelay") && !$("#olRelay").value) $("#olRelay").value = link.relay || DEFAULT_RELAY;
    $("#olRelay").disabled = on || busy; $("#olGo").disabled = on || busy; $("#olStop").hidden = !(on || busy);
    $("#olGive").hidden = !link.key || !link.relay; $("#olUrl").value = link.url; $("#olKey").value = link.key;
    $("#olHint").textContent = hint; $("#olHint").hidden = !hint;
    $("#olHelp").innerHTML = on ? `<b>Next, in ChatGPT (once):</b> open <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener" style="color:var(--sel,#3aa0ff)">chatgpt.com/plugins</a>, press +, Add custom MCP server. Name: BIMja-agent. Connection: Server URL, and paste the Server URL from here. Authentication: OAuth. Tick "I understand and want to continue" and press Create as a plugin. ChatGPT opens the relay's sign-in page: press Copy next to Link key here, paste it there and press Connect. Then install the plugin. In a chat, type @ and choose BIMja-agent. On later days only this window has to be connected again.`
      : s === "unreachable" ? "Check the relay address. A relay is a small program on the internet that someone has to put there once: see relay/README.md in the BIMja repository."
      : s === "replaced" ? "Press Connect this window to bring ChatGPT back here; the other window is then let go."
      : link.relay ? "" : "Type the address of a BIMja relay. There is none built in yet: relay/README.md in the BIMja repository says how to put one on your own Cloudflare account (free plan).";
  }
  $("#olForm").onsubmit = (e) => { e.preventDefault(); hint = link.connect($("#olRelay").value) ? "" : "That is not a relay address. It starts with https://"; render(); };
  $("#olStop").onclick = () => { link.disconnect(); render(); };
  $("#olOut").onclick = () => { if (!confirm("Sign ChatGPT out of this link? It has to sign in again, with the link key, before it can work in this window.")) return; hint = link.signOut() ? "ChatGPT is signed out of this link." : "Connect this window first."; render(); };
  $("#olNew").onclick = () => { if (link.key && !confirm("Make a new key? ChatGPT's sign-in ends with the old key: it has to sign in again with the new one.")) return; link.renew(); hint = link.key ? "New key made. ChatGPT has to sign in again: paste the new key on the sign-in page it opens." : ""; render(); };
  host.addEventListener("click", async (e) => { const b = e.target.closest("[data-copy]"); if (!b) return; try { await navigator.clipboard.writeText(link[b.dataset.copy] || ""); hint = b.dataset.copy === "url" ? "Server URL copied." : b.dataset.copy === "key" ? "Link key copied. Paste it only on the relay's sign-in page that ChatGPT opened for you." : "Copied. Paste it only into ChatGPT's own form."; } catch { hint = "The browser did not allow copying. Select the text in the box and copy it."; if (b.dataset.copy === "key") $("#olKey").type = "text"; } render(); });
  addEventListener("bimja-online", render);
  render(); link.resume();
  return link;
}

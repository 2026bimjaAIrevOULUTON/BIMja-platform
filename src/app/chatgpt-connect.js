// ChatGPT connection, in Settings: hands the OpenAI tunnel ID and the tunnel key to the local companion
// (plugin/chatgpt/connect.mjs, started by START-BIMJA-FOR-CHATGPT.cmd), which runs OpenAI's tunnel-client.
// Loaded the first time Settings is opened, so it costs nothing on first load.
// Where ChatGPT works is chosen at each Connect: this window (it can then read and change the project open here) or a
// new, empty one. For this window the companion hands back a one-time local address, passed to the agent link.
// The key is sent once to 127.0.0.1 and then cleared from the field. It is never put in localStorage, in the project
// or anywhere else by this page. The tunnel ID is remembered by the companion, not here.
const A = 'style="color:var(--sel,#3aa0ff)"';
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const WORDS = { idle: "Not connected", checking: "Checking…", running: "Connected", stopping: "Disconnecting…", failed: "Not connected" };

import { mountDesktop } from "./chatgpt-desktop.js";
import { mountOnline } from "./chatgpt-online.js";

export const DEFAULT_LINK = "ws://127.0.0.1:47616/pair";

/** Builds the section inside `host`. `link` is the companion's address: its private link, or the usual local one. */
export function mountChatgptConnect(host, { link = DEFAULT_LINK, toast = () => {} } = {}) {
  const box = host; const field = "width:100%;box-sizing:border-box;padding:6px;background:var(--sunk,#060607);color:inherit;border:1px solid var(--line-2,#36363e);border-radius:6px";
  box.innerHTML = `
    <p id="cgState" style="margin:0 0 6px"></p>
    <form id="cgForm" autocomplete="off">
      <label style="display:block;margin:6px 0">Tunnel ID<input id="cgId" spellcheck="false" placeholder="tunnel_…" style="${field};font:12px var(--mono,monospace)"></label>
      <label style="display:block;margin:6px 0">Tunnel key<input id="cgKey" type="password" autocomplete="off" placeholder="OpenAI's runtime API key: typed each time, not saved" style="${field}"></label>
      <fieldset id="cgWhere" style="border:0;padding:0;margin:8px 0"><legend style="padding:0;margin:0 0 4px">ChatGPT works in</legend>
        <label style="display:block;margin:3px 0"><input type="radio" name="cgTarget" value="window"> This window. ChatGPT can read and change the project open here.</label>
        <label style="display:block;margin:3px 0"><input type="radio" name="cgTarget" value="empty"> A new, empty BIMja window. This window stays private.</label></fieldset>
      <div class="row"><button class="btn primary" id="cgGo" type="submit">Connect</button><button class="btn" id="cgStop" type="button" hidden>Disconnect</button><button class="btn" id="cgHere" type="button" hidden>Let ChatGPT work in this window again</button><button class="btn ghost" id="cgRetry" type="button" hidden>Look again</button></div>
    </form>
    <label id="cgAutoRow" hidden style="display:block;margin:8px 0 0"><input type="checkbox" id="cgAuto"> Start BIMja's start window when I sign in to Windows. The tunnel key is still typed at each Connect.</label>
    <p id="cgAutoNote" class="note" hidden style="margin:4px 0 0"></p>
    <p id="cgHint" role="alert" hidden style="margin:8px 0 0;color:var(--med,#e8b339)"></p>
    <p id="cgHelp" style="margin:8px 0 0"></p>
    <pre id="cgLog" style="margin:8px 0 0;max-height:110px;overflow:auto;white-space:pre-wrap;font:11px var(--mono,monospace);opacity:.8"></pre>
    <p class="note">Puts BIMja-agent into ChatGPT through OpenAI's Secure MCP Tunnel. The tunnel ID is remembered on this PC. One tunnel can be connected from one PC at a time, so each PC in use needs its own tunnel ID. The key is not saved anywhere: it goes once to the start window on this PC, and you type it again next time. What ChatGPT asks and what BIMja answers passes through OpenAI. With "This window", that includes whatever is open in this window, so choose it only for a project that may go there.</p>`;
  const $ = (s) => box.querySelector(s); let ws = null, st = null, typedId = false, hint = "", given = "", desk = null; // given: the address handed to this window
  const lk = () => window.__bimjaLink || {};
  addEventListener("bimja-link-chosen", () => render());
  $("#cgId").addEventListener("input", () => { typedId = true; });
  const live = () => ws?.readyState === 1;
  const send = (o) => { if (live()) { ws.send(JSON.stringify(o)); return true; } return false; };

  function render() {
    const s = st?.state || "idle", on = live() && s === "running", busy = !ws || ws.readyState === 0;
    const win = on && st.target === "window", here = win && !!lk().chosen, linked = here && !!lk().connected;
    const where = !on ? "" : st.target === "empty" ? "ChatGPT works in a new, empty BIMja window. It opens at ChatGPT's first request." : linked ? "ChatGPT works in this window and can read and change the project open here."
      : here ? "This window is chosen. Waiting for ChatGPT's side of the tunnel to start…" : given || st.here ? "ChatGPT is connected, but this window was disconnected from it. It can read nothing until a window is connected."
      : "ChatGPT works in the BIMja window where Connect was pressed, not in this one. To move it here, press Disconnect and connect from this window.";
    $("#cgWhere").hidden = on; $("#cgHere").hidden = !(win && !here && given); for (const r of box.querySelectorAll("[name=cgTarget]")) r.disabled = !live() || s === "checking";
    // The tunnel program running is not yet a tunnel that works: what it reports about its own link to OpenAI decides the word and the colour.
    const reach = on ? st.reach : null, bad = reach?.state === "bad", wait = !!reach && reach.state !== "ok" && !bad, unsure = reach?.state === "unchecked";
    lk().setTunnel?.(win ? (bad ? "bad" : unsure ? "" : wait ? "wait" : "ok") : ""); // the bar on the view says the same as this section
    const word = !live() ? (busy ? "Looking for the start window…" : "The start window is not running") : bad ? "Started, but not connected to OpenAI" : unsure ? "Started; the link to OpenAI could not be checked" : wait ? "Connecting to OpenAI…" : WORDS[s];
    $("#cgState").innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${on && !bad && !wait ? "var(--ok,#46c37b)" : live() && (s === "checking" || on) ? "var(--med,#e8b339)" : "var(--faint,#6f6c6a)"}"></span> <b>${esc(word)}</b>${bad || unsure ? `<br><span style="color:var(--med,#e8b339)">${esc(reach.text)}</span>` : ""}${where ? `<br>${esc(where)}` : ""}`;
    if (st && !typedId && !$("#cgId").value) $("#cgId").value = st.tunnelId || "";
    $("#cgGo").disabled = !live() || s === "checking" || on; $("#cgStop").hidden = !on; $("#cgRetry").hidden = live() || busy; $("#cgKey").disabled = !live() || on; $("#cgId").disabled = !live() || on;
    $("#cgAutoRow").hidden = !(live() && st?.canAutostart); $("#cgAuto").checked = !!st?.autostart;
    const auto = !live() || !st?.canAutostart ? "" : st.autostart ? `It starts minimised, with no browser tab: after signing in, open ${st.app || "BIMja"} yourself. To remove it by hand, delete "BIMja ChatGPT connection.cmd" from your Startup folder (Windows key + R, then shell:startup).`
      : st.autostartOther ? `Start at sign-in is set for another BIMja folder: ${st.autostartOther}. Tick the box to use this folder instead.` : "";
    $("#cgAutoNote").textContent = auto; $("#cgAutoNote").hidden = !auto;
    $("#cgHint").textContent = hint; $("#cgHint").hidden = !hint;
    $("#cgLog").textContent = live() ? (st?.log || []).join("\n") : "";
    desk?.render();
    $("#cgHelp").innerHTML = busy ? "" : !live() ? `A web page cannot start the tunnel by itself. In the BIMja folder on this PC, double-click <code>START-BIMJA-FOR-CHATGPT.cmd</code> (or run <code>node plugin/chatgpt/connect.mjs</code>), leave that window open, then press Look again. It works with BIMja opened from this PC (a localhost address, any port).`
      : st && !st.packages ? `Run <code>npm ci</code> once in the BIMja folder, then start the start file again.`
      : st && !st.tunnelClient ? `OpenAI's <code>tunnel-client</code> was not found. Download it from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>Tunnels page</a> and unzip it into a folder named <code>tunnel-client</code> next to the start file: <code>${esc(st.tunnelClientFolder)}</code>.`
      : on && (bad || (wait && !unsure)) ? "" : on ? `<b>Next, in ChatGPT:</b> open <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener" ${A}>chatgpt.com/plugins</a>, press +, Add custom MCP server. Name: BIMja-agent. Connection: Tunnel, then pick this tunnel or paste the tunnel ID. Authentication: No authentication. Tick "I understand and want to continue", press Create as a plugin, then install the plugin. In a chat, type @ and choose BIMja-agent. If the tunnel is not offered there, it is not linked to your ChatGPT workspace: see <code>${esc(st.adminFile || "ADMIN-REQUEST.txt")}</code> in the BIMja folder.`
      : `<b>Tunnel ID:</b> on the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>OpenAI Tunnels page</a>, the line that starts with tunnel_. <b>Tunnel key</b> (OpenAI calls it a runtime API key): on the <a href="https://platform.openai.com/settings/organization/api-keys" target="_blank" rel="noopener" ${A}>API keys page</a> of the same organisation, create a new secret key, choose Restricted, set Tunnels to Read and Use (not All, and not an admin key), then copy it once and paste it here. Your account also needs Read and Use on that tunnel. If the Tunnels page shows no associated workspace for the tunnel, ChatGPT at your company will not offer it: <code>${esc(st?.adminFile || "ADMIN-REQUEST.txt")}</code> in the BIMja folder has the request to send.`;
  }
  $("#cgForm").onsubmit = (e) => {
    e.preventDefault(); const target = box.querySelector("[name=cgTarget]:checked")?.value;
    if (!target) { hint = "Choose where ChatGPT works first: this window, or a new, empty one."; return render(); } // said here, in the section: Settings covers the app's own messages
    hint = "";
    const key = $("#cgKey").value; $("#cgKey").value = ""; given = ""; // the key leaves the page at once
    if (!send({ type: "cg.connect", tunnelId: $("#cgId").value.trim(), key, target })) { hint = "The start window is not running, so nothing was connected."; render(); }
  };
  $("#cgStop").onclick = () => { if (!desk.holds()) lk().release?.(); given = ""; hint = send({ type: "cg.stop" }) ? "" : "The start window did not answer, so the tunnel may still be running. Press Look again, then Disconnect, or close the start window."; render(); };
  for (const r of box.querySelectorAll("[name=cgTarget]")) r.onchange = () => { hint = ""; render(); };
  $("#cgAuto").onchange = (e) => { if (!send({ type: "cg.autostart", on: e.target.checked })) e.target.checked = !e.target.checked; };
  $("#cgHere").onclick = () => { if (given) lk().choose?.(given); render(); };

  // The link this page was opened with belongs to one start window. If that one is gone, another may run at the usual local address.
  const links = link === DEFAULT_LINK ? [link] : [link, DEFAULT_LINK];
  function open(i = 0) {
    if (typeof i !== "number") i = 0;
    if (ws && ws.readyState < 2) return;
    try { ws = new WebSocket(links[i]); } catch { ws = { readyState: 3 }; return i + 1 < links.length ? open(i + 1) : render(); }
    const mine = ws; let opened = false; const upd = () => { if (ws === mine) render(); };
    ws.onopen = () => { opened = true; desk.ask(lk().chosenAt || ""); upd(); }; ws.onerror = upd;
    ws.onclose = () => { if (ws === mine && !opened && i + 1 < links.length) { ws = null; return open(i + 1); } upd(); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } const mine = desk.message(m); if (mine === true) return;
      // A window chosen for the tunnel is let go when the tunnel is not running; one held for the desktop app is not the tunnel's.
      const idle = () => { if (st && st.state !== "running" && st.state !== "checking") { if (lk().chosen && !desk.holds()) lk().release?.(); given = ""; } };
      if (mine === "none") { idle(); return upd(); }
      if (m.type === "cg.status") { st = m.status; idle(); upd(); }
      else if (m.type === "cg.link" && typeof m.url === "string") { given = m.url; lk().choose?.(m.url); upd(); } };
    render();
  }
  $("#cgRetry").onclick = () => open(0);
  // The ChatGPT desktop app's part (chatgpt-desktop.js): the form values for this folder, and the choice of this window.
  const deskHost = document.createElement("div"); box.appendChild(deskHost); desk = mountDesktop(deskHost, { send, state: () => st, live });
  open();
  // The online link (chatgpt-online.js) needs neither the start window nor the tunnel: its part stands below, on its own.
  const online = document.createElement("div"); box.appendChild(online); mountOnline(online);
  return { retry: () => open(0), state: () => st, connected: live };
}

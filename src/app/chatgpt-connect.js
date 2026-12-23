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

export const DEFAULT_LINK = "ws://127.0.0.1:47616/pair";

/** Builds the section inside `host`. `link` is the companion's address: its private link, or the usual local one. */
export function mountChatgptConnect(host, { link = DEFAULT_LINK, toast = () => {} } = {}) {
  const box = host; const field = "width:100%;box-sizing:border-box;padding:6px;background:var(--sunk,#060607);color:inherit;border:1px solid var(--line-2,#36363e);border-radius:6px";
  box.innerHTML = `
    <p id="cgState" style="margin:0 0 6px"></p>
    <form id="cgForm" autocomplete="off">
      <label style="display:block;margin:6px 0">Tunnel ID<input id="cgId" spellcheck="false" placeholder="tunnel_…" style="${field};font:12px var(--mono,monospace)"></label>
      <label style="display:block;margin:6px 0">Tunnel key<input id="cgKey" type="password" autocomplete="off" placeholder="typed each time, not saved" style="${field}"></label>
      <fieldset id="cgWhere" style="border:0;padding:0;margin:8px 0"><legend style="padding:0;margin:0 0 4px">ChatGPT works in</legend>
        <label style="display:block;margin:3px 0"><input type="radio" name="cgTarget" value="window"> This window. ChatGPT can read and change the project open here.</label>
        <label style="display:block;margin:3px 0"><input type="radio" name="cgTarget" value="empty"> A new, empty BIMja window. This window stays private.</label></fieldset>
      <div class="row"><button class="btn primary" id="cgGo" type="submit">Connect</button><button class="btn" id="cgStop" type="button" hidden>Disconnect</button><button class="btn" id="cgHere" type="button" hidden>Let ChatGPT work in this window again</button><button class="btn ghost" id="cgRetry" type="button" hidden>Look again</button></div>
    </form>
    <label id="cgAutoRow" hidden style="display:block;margin:8px 0 0"><input type="checkbox" id="cgAuto"> Start BIMja's start window when I sign in to Windows. The tunnel key is still typed at each Connect.</label>
    <p id="cgHint" role="alert" hidden style="margin:8px 0 0;color:var(--med,#e8b339)"></p>
    <p id="cgHelp" style="margin:8px 0 0"></p>
    <pre id="cgLog" style="margin:8px 0 0;max-height:110px;overflow:auto;white-space:pre-wrap;font:11px var(--mono,monospace);opacity:.8"></pre>
    <p class="note">Puts BIMja-agent into ChatGPT through OpenAI's Secure MCP Tunnel. The tunnel ID is remembered on this PC. One tunnel can be connected from one PC at a time, so each PC in use needs its own tunnel ID. The key is not saved anywhere: it goes once to the start window on this PC, and you type it again next time. What ChatGPT asks and what BIMja answers passes through OpenAI. With "This window", that includes whatever is open in this window, so choose it only for a project that may go there.</p>`;
  const $ = (s) => box.querySelector(s); let ws = null, st = null, typedId = false, hint = "", given = ""; // given: the address handed to this window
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
    $("#cgState").innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${on ? "var(--ok,#46c37b)" : live() && s === "checking" ? "var(--med,#e8b339)" : "var(--faint,#6f6c6a)"}"></span> <b>${esc(live() ? WORDS[s] : busy ? "Looking for the start window…" : "The start window is not running")}</b>${where ? `<br>${esc(where)}` : ""}`;
    if (st && !typedId && !$("#cgId").value) $("#cgId").value = st.tunnelId || "";
    $("#cgGo").disabled = !live() || s === "checking" || on; $("#cgStop").hidden = !on; $("#cgRetry").hidden = live() || busy; $("#cgKey").disabled = !live() || on; $("#cgId").disabled = !live() || on;
    $("#cgAutoRow").hidden = !(live() && st?.canAutostart); $("#cgAuto").checked = !!st?.autostart;
    $("#cgHint").textContent = hint; $("#cgHint").hidden = !hint;
    $("#cgLog").textContent = live() ? (st?.log || []).join("\n") : "";
    $("#cgHelp").innerHTML = busy ? "" : !live() ? `A web page cannot start the tunnel by itself. In the BIMja folder on this PC, double-click <code>START-BIMJA-FOR-CHATGPT.cmd</code> (or run <code>node plugin/chatgpt/connect.mjs</code>), leave that window open, then press Look again. It works with BIMja opened from this PC (a localhost address, any port).`
      : st && !st.packages ? `Run <code>npm ci</code> once in the BIMja folder, then start the start file again.`
      : st && !st.tunnelClient ? `OpenAI's <code>tunnel-client</code> was not found. Download it from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>Tunnels page</a> and unzip it into a folder named <code>tunnel-client</code> next to the start file: <code>${esc(st.tunnelClientFolder)}</code>.`
      : on ? `<b>Next:</b> on <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener" ${A}>chatgpt.com/plugins</a> press +, Add custom MCP server, name it BIMja-agent, Connection: Tunnel, pick this tunnel, Create as a plugin. Then type @ in a chat and choose BIMja-agent.`
      : `The tunnel ID and key come from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>OpenAI Tunnels page</a> of your company's OpenAI organisation. If you are not its admin, ask them once for: a tunnel associated with your ChatGPT Enterprise workspace, Tunnels Read and Use for your account, a runtime key, and custom MCP servers allowed for your role. A tunnel that shows no associated workspace on that page is not linked to your company's ChatGPT: only that admin can link one.`;
  }
  $("#cgForm").onsubmit = (e) => {
    e.preventDefault(); const target = box.querySelector("[name=cgTarget]:checked")?.value;
    if (!target) { hint = "Choose where ChatGPT works first: this window, or a new, empty one."; return render(); } // said here, in the section: Settings covers the app's own messages
    hint = "";
    const key = $("#cgKey").value; $("#cgKey").value = ""; given = ""; // the key leaves the page at once
    if (!send({ type: "cg.connect", tunnelId: $("#cgId").value.trim(), key, target })) { hint = "The start window is not running, so nothing was connected."; render(); }
  };
  $("#cgStop").onclick = () => { lk().release?.(); given = ""; hint = send({ type: "cg.stop" }) ? "" : "The start window did not answer, so the tunnel may still be running. Press Look again, then Disconnect, or close the start window."; render(); };
  for (const r of box.querySelectorAll("[name=cgTarget]")) r.onchange = () => { hint = ""; render(); };
  $("#cgAuto").onchange = (e) => { if (!send({ type: "cg.autostart", on: e.target.checked })) e.target.checked = !e.target.checked; };
  $("#cgHere").onclick = () => { if (given) lk().choose?.(given); render(); };

  function open() {
    if (ws && ws.readyState < 2) return;
    try { ws = new WebSocket(link); } catch { ws = { readyState: 3 }; return render(); }
    const mine = ws; const upd = () => { if (ws === mine) render(); };
    ws.onopen = upd; ws.onclose = upd; ws.onerror = upd;
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.type === "cg.status") { st = m.status; if (st.state !== "running" && st.state !== "checking") { if (lk().chosen) lk().release?.(); given = ""; } upd(); }
      else if (m.type === "cg.link" && typeof m.url === "string") { given = m.url; lk().choose?.(m.url); upd(); } };
    render();
  }
  $("#cgRetry").onclick = open;
  open();
  return { retry: open, state: () => st, connected: live };
}

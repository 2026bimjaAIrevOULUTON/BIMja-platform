// ChatGPT connection, in Settings: hands the OpenAI tunnel ID and the tunnel key to the local companion
// (plugin/chatgpt/connect.mjs, started by START-BIMJA-FOR-CHATGPT.cmd), which runs OpenAI's tunnel-client.
// Loaded the first time Settings is opened, so it costs nothing on first load.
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
      <div class="row"><button class="btn primary" id="cgGo" type="submit">Connect</button><button class="btn" id="cgStop" type="button" hidden>Disconnect</button><button class="btn ghost" id="cgRetry" type="button" hidden>Look again</button></div>
    </form>
    <p id="cgHelp" style="margin:8px 0 0"></p>
    <pre id="cgLog" style="margin:8px 0 0;max-height:110px;overflow:auto;white-space:pre-wrap;font:11px var(--mono,monospace);opacity:.8"></pre>
    <p class="note">Puts BIMja-agent into ChatGPT through OpenAI's Secure MCP Tunnel. The tunnel ID is remembered on this PC. The key is not saved anywhere: it goes once to the start window on this PC, and you type it again next time. What ChatGPT asks and what BIMja answers passes through OpenAI, so keep confidential projects closed while connected.</p>`;
  const $ = (s) => box.querySelector(s); let ws = null, st = null, typedId = false;
  $("#cgId").addEventListener("input", () => { typedId = true; });
  const live = () => ws?.readyState === 1;
  const send = (o) => { if (live()) { ws.send(JSON.stringify(o)); return true; } return false; };

  function render() {
    const s = st?.state || "idle", on = live() && s === "running", busy = !ws || ws.readyState === 0;
    $("#cgState").innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${on ? "var(--ok,#46c37b)" : live() && s === "checking" ? "var(--med,#e8b339)" : "var(--faint,#6f6c6a)"}"></span> <b>${esc(live() ? WORDS[s] : busy ? "Looking for the start window…" : "The start window is not running")}</b>`;
    if (st && !typedId && !$("#cgId").value) $("#cgId").value = st.tunnelId || "";
    $("#cgGo").disabled = !live() || s === "checking" || on; $("#cgStop").hidden = !on; $("#cgRetry").hidden = live() || busy; $("#cgKey").disabled = !live() || on; $("#cgId").disabled = !live() || on;
    $("#cgLog").textContent = live() ? (st?.log || []).join("\n") : "";
    $("#cgHelp").innerHTML = busy ? "" : !live() ? `A web page cannot start the tunnel by itself. In the BIMja folder on this PC, double-click <code>START-BIMJA-FOR-CHATGPT.cmd</code> (or run <code>node plugin/chatgpt/connect.mjs</code>), leave that window open, then press Look again. It works with BIMja opened from this PC (a localhost address, any port).`
      : st && !st.packages ? `Run <code>npm ci</code> once in the BIMja folder, then start the start file again.`
      : st && !st.tunnelClient ? `OpenAI's <code>tunnel-client</code> was not found. Download it from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>Tunnels page</a> and unzip it into <code>${esc(st.tunnelClientFolder)}</code>.`
      : on ? `<b>Next:</b> on <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener" ${A}>chatgpt.com/plugins</a> press +, Add custom MCP server, name it BIMja-agent, Connection: Tunnel, pick this tunnel, Create as a plugin. Then type @ in a chat and choose BIMja-agent.`
      : `The tunnel ID and key come from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>OpenAI Tunnels page</a>.`;
  }
  $("#cgForm").onsubmit = (e) => {
    e.preventDefault(); const key = $("#cgKey").value; $("#cgKey").value = ""; // the key leaves the page at once
    if (!send({ type: "cg.connect", tunnelId: $("#cgId").value.trim(), key })) toast("The start window is not running.");
  };
  $("#cgStop").onclick = () => send({ type: "cg.stop" });

  function open() {
    if (ws && ws.readyState < 2) return;
    try { ws = new WebSocket(link); } catch { ws = { readyState: 3 }; return render(); }
    const mine = ws; const upd = () => { if (ws === mine) render(); };
    ws.onopen = upd; ws.onclose = upd; ws.onerror = upd;
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.type === "cg.status") { st = m.status; upd(); } };
    render();
  }
  $("#cgRetry").onclick = open;
  open();
  return { retry: open, state: () => st, connected: live };
}
